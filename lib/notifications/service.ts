import "server-only";
import { Resend } from "resend";
import { getSiteUrl } from "@/lib/env";
import { getEmailFrom, getEmailMode, getResendApiKey, isIntegrationConfigured } from "@/lib/env.server";
import { computeInventoryMetrics, historyDaysSince, SALES_WINDOW_DAYS } from "@/lib/inventory/calc";
import { detectSalesSpike, SPIKE_RECENT_DAYS } from "@/lib/inventory/spike";
import { usersWithFullAccess } from "@/lib/billing/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { createMockMailer, createResendMailer, emailErrorMessage, type Mailer, type ResendSendFn } from "./mailer";
import {
  type AlertItem,
  alertLevelOf,
  buildStockAlertEmail,
  buildTestEmail,
  DEFAULT_NOTIFICATION_SETTINGS,
  type EscalatedLevel,
  type NotificationSettings,
  shouldEmail,
} from "./stock-alert";
import { buildSalesSpikeEmail, type SpikeAlertItem } from "./spike-alert";

/*
 * Low-stock e-mail alerts. Runs on the server with the admin client; every
 * query is filtered by the user id the caller got from requireUser() or from
 * the sync engine. Failures never break the action that changed the stock.
 */

type Admin = ReturnType<typeof createAdminClient>;

export function getMailer(): Mailer {
  if (getEmailMode() !== "resend") return createMockMailer();
  const key = getResendApiKey();
  if (!key) return { mode: "resend", send: async () => ({ ok: false, errorCode: "not_configured" }) };
  const resend = new Resend(key);
  const sendFn: ResendSendFn = (payload, options) => resend.emails.send(payload, options);
  return createResendMailer(sendFn);
}

async function loadSettings(admin: Admin, userId: string): Promise<NotificationSettings> {
  const { data, error } = await admin
    .from("notification_settings")
    .select("email_enabled, notify_stockout, notify_reorder, notify_spike, recipient_email")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("NOTIFICATION_SETTINGS_LOAD_FAILED");
  return data ?? DEFAULT_NOTIFICATION_SETTINGS;
}

async function recipientOf(admin: Admin, userId: string, settings: NotificationSettings): Promise<string | null> {
  if (settings.recipient_email) return settings.recipient_email;
  const { data } = await admin.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

export type Delivery = { ok: true; mode: Mailer["mode"] } | { ok: false; errorCode: string };
export type MailKind = "stock_alert" | "test" | "billing" | "sales_spike";
const IDEMPOTENCY_PREFIX: Record<MailKind, string> = { stock_alert: "stock-alert", test: "test", billing: "billing", sales_spike: "sales-spike" };

/** Log first (pending), send with the log id as idempotency key, then record the result. */
export async function deliver(
  admin: Admin,
  userId: string,
  kind: MailKind,
  to: string,
  mail: { subject: string; text: string; html: string },
  mailer: Mailer,
): Promise<Delivery> {
  const { data: log, error } = await admin
    .from("email_logs")
    .insert({
      user_id: userId,
      kind,
      mode: mailer.mode,
      to_email: to,
      subject: mail.subject,
      body_text: mail.text,
      // The HTML is kept only in test mode, for the in-app outbox preview.
      body_html: mailer.mode === "mock" ? mail.html : null,
    })
    .select("id")
    .single();
  if (error || !log) throw new Error("EMAIL_LOG_INSERT_FAILED");

  const result = await mailer.send({
    from: getEmailFrom(),
    to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    idempotencyKey: `${IDEMPOTENCY_PREFIX[kind]}/${log.id}`,
  });
  await admin
    .from("email_logs")
    .update(
      result.ok
        ? { status: "sent", provider_id: result.providerId, sent_at: new Date().toISOString() }
        : { status: "failed", error_code: result.errorCode },
    )
    .eq("id", log.id)
    .eq("user_id", userId);
  return result.ok ? { ok: true, mode: mailer.mode } : { ok: false, errorCode: result.errorCode };
}

export type AlertCheckResult = {
  escalated: number;
  emailed: number;
  status: "sent" | "failed" | "none" | "skipped";
  /** PHASE 9: products that just started spiking, and how many were e-mailed. */
  spikes: number;
  spikeEmailed: number;
};

const SKIPPED: AlertCheckResult = { escalated: 0, emailed: 0, status: "skipped", spikes: 0, spikeEmailed: 0 };
const FAILED: AlertCheckResult = { escalated: 0, emailed: 0, status: "failed", spikes: 0, spikeEmailed: 0 };

/**
 * Recompute every product's alert level and sales spike, record them, and
 * e-mail the products that just got worse / just started spiking (only what
 * the user turned on). Never throws: stock changes must not fail because of
 * an alert problem.
 */
export async function checkStockAlerts(userId: string, mailer: Mailer = getMailer()): Promise<AlertCheckResult> {
  if (!isIntegrationConfigured()) return SKIPPED;
  try {
    // No alerts for read-only (expired / canceled) or card-less accounts.
    if (!(await usersWithFullAccess([userId])).has(userId)) return SKIPPED;
    const admin = createAdminClient();
    const now = new Date();
    const since = new Date(now.getTime() - SALES_WINDOW_DAYS * 86_400_000);
    const recentSince = new Date(now.getTime() - SPIKE_RECENT_DAYS * 86_400_000);

    const [productsRes, salesRes, recentRes, historyRes] = await Promise.all([
      admin
        .from("products")
        .select("id, name, sku, option_name, current_stock, safety_stock, lead_time_days, status, tracking_started_at")
        .eq("user_id", userId),
      admin.rpc("product_sales_for_user", { p_user_id: userId, p_since: since.toISOString() }),
      admin.rpc("product_sales_for_user", { p_user_id: userId, p_since: recentSince.toISOString() }),
      admin
        .from("sync_logs")
        .select("range_from")
        .eq("user_id", userId)
        .eq("job_type", "orders")
        .eq("status", "success")
        .not("range_from", "is", null)
        .order("range_from", { ascending: true })
        .limit(1),
    ]);
    if (productsRes.error || salesRes.error || recentRes.error || historyRes.error) throw new Error("ALERT_DATA_LOAD_FAILED");

    const toMap = (rows: unknown) => {
      const m = new Map<string, number>();
      for (const r of (rows ?? []) as { product_id: string; units: number | string }[]) m.set(r.product_id, Number(r.units));
      return m;
    };
    const sales = toMap(salesRes.data);
    const recent = toMap(recentRes.data);
    const historyStart = historyRes.data?.[0]?.range_from ? new Date(historyRes.data[0].range_from as string) : null;

    const items = new Map<string, Omit<AlertItem, "level">>();
    const spikes = new Map<string, SpikeAlertItem>();
    const levels = (productsRes.data ?? []).map((p) => {
      const id = p.id as string;
      const tracking = new Date(p.tracking_started_at as string);
      const start = historyStart && historyStart < tracking ? historyStart : tracking;
      const historyDays = historyDaysSince(start, now);
      const sales30d = historyStart ? (sales.get(id) ?? 0) : null;
      const m = computeInventoryMetrics({
        currentStock: p.current_stock as number,
        safetyStock: p.safety_stock as number,
        leadTimeDays: p.lead_time_days as number,
        sales30d,
        historyDays,
      });
      const base = {
        name: p.name as string,
        optionName: (p.option_name as string | null) ?? null,
        sku: p.sku as string,
        currentStock: p.current_stock as number,
      };
      items.set(id, { ...base, safetyStock: p.safety_stock as number, recommendedQty: m.recommendedQty });
      const spike =
        p.status === "active"
          ? detectSalesSpike({ sales3d: historyStart ? (recent.get(id) ?? 0) : null, sales30d, historyDays, currentStock: base.currentStock })
          : null;
      if (spike) spikes.set(id, { ...base, ...spike });
      return { product_id: id, level: alertLevelOf(m.status, p.status === "active") };
    });

    // 1. Stock level (재고 부족 / 발주 필요)
    const { data: escalated, error: escError } = await admin.rpc("escalate_stock_alerts", { p_user_id: userId, p_levels: levels });
    if (escError) throw new Error("ALERT_ESCALATE_FAILED");
    const up = (escalated ?? []) as { product_id: string; level: EscalatedLevel }[];

    // 2. Sales spike (판매 급증)
    const { data: started, error: spikeError } = await admin.rpc("mark_sales_spikes", { p_user_id: userId, p_product_ids: [...spikes.keys()] });
    if (spikeError) throw new Error("SPIKE_MARK_FAILED");
    const newSpikes = ((started ?? []) as { product_id: string }[]).map((r) => r.product_id).filter((id) => spikes.has(id));

    const result: AlertCheckResult = { escalated: up.length, emailed: 0, status: "none", spikes: newSpikes.length, spikeEmailed: 0 };
    if (up.length === 0 && newSpikes.length === 0) return result;

    const settings = await loadSettings(admin, userId);
    const toSend: AlertItem[] = up
      .filter((e) => shouldEmail(e.level, settings) && items.has(e.product_id))
      .map((e) => ({ ...items.get(e.product_id)!, level: e.level }));
    const spikeToSend = settings.email_enabled && settings.notify_spike ? newSpikes.map((id) => spikes.get(id)!) : [];
    if (toSend.length === 0 && spikeToSend.length === 0) return result;

    const to = await recipientOf(admin, userId, settings);
    if (!to) return { ...result, status: "failed" };
    let failed = false;
    if (toSend.length > 0) {
      const r = await deliver(admin, userId, "stock_alert", to, buildStockAlertEmail(toSend, getSiteUrl()), mailer);
      if (r.ok) result.emailed = toSend.length;
      else failed = true;
    }
    if (spikeToSend.length > 0) {
      const r = await deliver(admin, userId, "sales_spike", to, buildSalesSpikeEmail(spikeToSend, getSiteUrl()), mailer);
      if (r.ok) result.spikeEmailed = spikeToSend.length;
      else failed = true;
    }
    return { ...result, status: failed ? "failed" : "sent" };
  } catch (err) {
    console.error("[alerts] check failed", err instanceof Error ? err.message.slice(0, 60) : "unknown");
    return FAILED;
  }
}

export async function sendTestEmail(userId: string): Promise<{ ok: boolean; message: string }> {
  if (!isIntegrationConfigured()) return { ok: false, message: "서버 설정(SUPABASE_SECRET_KEY 등)이 없어 메일 기능을 쓸 수 없습니다." };
  try {
    const admin = createAdminClient();
    const settings = await loadSettings(admin, userId);
    const to = await recipientOf(admin, userId, settings);
    if (!to) return { ok: false, message: "받을 이메일 주소가 없습니다." };
    const mailer = getMailer();
    const result = await deliver(admin, userId, "test", to, buildTestEmail(getSiteUrl()), mailer);
    if (!result.ok) return { ok: false, message: emailErrorMessage(result.errorCode) };
    return {
      ok: true,
      message: result.mode === "mock" ? "테스트 모드라 실제로 보내지 않고 '보낸 메일함(테스트)'에 저장했습니다." : `${to}로 테스트 메일을 보냈습니다.`,
    };
  } catch (err) {
    console.error("[alerts] test mail failed", err instanceof Error ? err.message.slice(0, 60) : "unknown");
    return { ok: false, message: "메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
}
