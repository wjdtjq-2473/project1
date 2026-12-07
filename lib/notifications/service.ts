import "server-only";
import { Resend } from "resend";
import { getSiteUrl } from "@/lib/env";
import { getEmailFrom, getEmailMode, getResendApiKey, isIntegrationConfigured } from "@/lib/env.server";
import { computeInventoryMetrics, historyDaysSince, SALES_WINDOW_DAYS } from "@/lib/inventory/calc";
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
    .select("email_enabled, notify_stockout, notify_reorder, recipient_email")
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
export type MailKind = "stock_alert" | "test" | "billing";
const IDEMPOTENCY_PREFIX: Record<MailKind, string> = { stock_alert: "stock-alert", test: "test", billing: "billing" };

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

export type AlertCheckResult = { escalated: number; emailed: number; status: "sent" | "failed" | "none" | "skipped" };

/**
 * Recompute every product's alert level, record it, and e-mail the products
 * that just got worse (only the levels the user turned on).
 * Never throws: stock changes must not fail because of an alert problem.
 */
export async function checkStockAlerts(userId: string, mailer: Mailer = getMailer()): Promise<AlertCheckResult> {
  if (!isIntegrationConfigured()) return { escalated: 0, emailed: 0, status: "skipped" };
  try {
    // No alerts for read-only (expired / canceled) or card-less accounts.
    if (!(await usersWithFullAccess([userId])).has(userId)) return { escalated: 0, emailed: 0, status: "skipped" };
    const admin = createAdminClient();
    const now = new Date();
    const since = new Date(now.getTime() - SALES_WINDOW_DAYS * 86_400_000);

    const [productsRes, salesRes, historyRes] = await Promise.all([
      admin
        .from("products")
        .select("id, name, sku, option_name, current_stock, safety_stock, lead_time_days, status, tracking_started_at")
        .eq("user_id", userId),
      admin.rpc("product_sales_for_user", { p_user_id: userId, p_since: since.toISOString() }),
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
    if (productsRes.error || salesRes.error || historyRes.error) throw new Error("ALERT_DATA_LOAD_FAILED");

    const sales = new Map<string, number>();
    for (const r of (salesRes.data ?? []) as { product_id: string; units: number | string }[]) sales.set(r.product_id, Number(r.units));
    const historyStart = historyRes.data?.[0]?.range_from ? new Date(historyRes.data[0].range_from as string) : null;

    const items = new Map<string, Omit<AlertItem, "level">>();
    const levels = (productsRes.data ?? []).map((p) => {
      const tracking = new Date(p.tracking_started_at as string);
      const start = historyStart && historyStart < tracking ? historyStart : tracking;
      const m = computeInventoryMetrics({
        currentStock: p.current_stock as number,
        safetyStock: p.safety_stock as number,
        leadTimeDays: p.lead_time_days as number,
        sales30d: historyStart ? (sales.get(p.id as string) ?? 0) : null,
        historyDays: historyDaysSince(start, now),
      });
      items.set(p.id as string, {
        name: p.name as string,
        optionName: (p.option_name as string | null) ?? null,
        sku: p.sku as string,
        currentStock: p.current_stock as number,
        safetyStock: p.safety_stock as number,
        recommendedQty: m.recommendedQty,
      });
      return { product_id: p.id, level: alertLevelOf(m.status, p.status === "active") };
    });

    const { data: escalated, error: escError } = await admin.rpc("escalate_stock_alerts", { p_user_id: userId, p_levels: levels });
    if (escError) throw new Error("ALERT_ESCALATE_FAILED");
    const up = (escalated ?? []) as { product_id: string; level: EscalatedLevel }[];
    if (up.length === 0) return { escalated: 0, emailed: 0, status: "none" };

    const settings = await loadSettings(admin, userId);
    const toSend: AlertItem[] = up
      .filter((e) => shouldEmail(e.level, settings) && items.has(e.product_id))
      .map((e) => ({ ...items.get(e.product_id)!, level: e.level }));
    if (toSend.length === 0) return { escalated: up.length, emailed: 0, status: "none" };

    const to = await recipientOf(admin, userId, settings);
    if (!to) return { escalated: up.length, emailed: 0, status: "failed" };
    const result = await deliver(admin, userId, "stock_alert", to, buildStockAlertEmail(toSend, getSiteUrl()), mailer);
    return { escalated: up.length, emailed: result.ok ? toSend.length : 0, status: result.ok ? "sent" : "failed" };
  } catch (err) {
    console.error("[alerts] check failed", err instanceof Error ? err.message.slice(0, 60) : "unknown");
    return { escalated: 0, emailed: 0, status: "failed" };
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
