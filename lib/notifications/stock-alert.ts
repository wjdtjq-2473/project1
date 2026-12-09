import type { InventoryStatus } from "@/lib/inventory/calc";

/*
 * Low-stock alert rules (pure functions, no I/O).
 *   level: none < reorder ("발주 필요") < stockout ("재고 부족")
 * A product is alerted when its level goes UP (the database stores the last
 * level). Going down only lowers the stored level, so the next rise alerts again.
 */

export type AlertLevel = "none" | "reorder" | "stockout";
export type EscalatedLevel = Exclude<AlertLevel, "none">;

export type NotificationSettings = {
  email_enabled: boolean;
  notify_stockout: boolean;
  notify_reorder: boolean;
  /** PHASE 9: sales spike alert. */
  notify_spike: boolean;
  recipient_email: string | null;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  email_enabled: true,
  notify_stockout: true,
  notify_reorder: true,
  notify_spike: true,
  recipient_email: null,
};

export const ALERT_LEVEL_LABELS: Record<EscalatedLevel, string> = {
  stockout: "재고 부족",
  reorder: "발주 필요",
};

export function alertLevelOf(status: InventoryStatus, productActive = true): AlertLevel {
  if (!productActive) return "none";
  if (status === "stockout") return "stockout";
  if (status === "reorder") return "reorder";
  return "none";
}

export function shouldEmail(level: EscalatedLevel, s: NotificationSettings): boolean {
  if (!s.email_enabled) return false;
  return level === "stockout" ? s.notify_stockout : s.notify_reorder;
}

export type AlertItem = {
  level: EscalatedLevel;
  name: string;
  optionName: string | null;
  sku: string;
  currentStock: number;
  safetyStock: number;
  recommendedQty: number | null;
};

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip line breaks so a product name cannot break the subject line. */
export function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, " ").trim();
}

const SUBJECT_NAME_MAX = 30;

/** One e-mail for all products that got worse in one check. Stockout first. */
export function buildStockAlertEmail(items: AlertItem[], siteUrl: string): { subject: string; text: string; html: string } {
  if (items.length === 0) throw new Error("NO_ALERT_ITEMS");
  const sorted = [...items].sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name, "ko") : a.level === "stockout" ? -1 : 1));
  const stockout = sorted.filter((i) => i.level === "stockout").length;
  const reorder = sorted.length - stockout;

  const first = oneLine(sorted[0].name);
  const firstShort = first.length > SUBJECT_NAME_MAX ? `${first.slice(0, SUBJECT_NAME_MAX)}…` : first;
  const head = stockout > 0 ? "재고 부족" : "발주 필요";
  const subject =
    sorted.length === 1 ? `[StockPilot] ${head}: ${firstShort}` : `[StockPilot] ${head}: ${firstShort} 외 ${sorted.length - 1}개`;

  const counts = [stockout ? `재고 부족 ${stockout}개` : "", reorder ? `발주 필요 ${reorder}개` : ""].filter(Boolean).join(", ");
  const inventoryUrl = `${siteUrl}/inventory`;
  const settingsUrl = `${siteUrl}/settings`;
  const label = (i: AlertItem) => (i.optionName ? `${oneLine(i.name)} (${oneLine(i.optionName)})` : oneLine(i.name));
  const rec = (i: AlertItem) => (i.recommendedQty === null ? "판매 데이터 부족" : `${i.recommendedQty}개`);

  const text = [
    `재고 알림: ${counts}`,
    "",
    ...sorted.map(
      (i) =>
        `- [${ALERT_LEVEL_LABELS[i.level]}] ${label(i)} / SKU ${oneLine(i.sku)} / 현재 ${i.currentStock}개 · 안전재고 ${i.safetyStock}개 · 추천 발주 ${rec(i)}`,
    ),
    "",
    `재고 화면: ${inventoryUrl}`,
    `알림 설정 변경: ${settingsUrl}`,
  ].join("\n");

  const rows = sorted
    .map(
      (i) => `<tr>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;color:${i.level === "stockout" ? "#b91c1c" : "#b45309"};font-weight:600;white-space:nowrap">${ALERT_LEVEL_LABELS[i.level]}</td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(label(i))}<br><span style="color:#6b7280;font-size:12px">SKU ${escapeHtml(oneLine(i.sku))}</span></td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right">${i.currentStock}</td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right">${i.safetyStock}</td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right">${escapeHtml(rec(i))}</td>
</tr>`,
    )
    .join("\n");

  const html = `<div style="font-family:sans-serif;color:#111827;max-width:640px">
<h2 style="margin:0 0 8px">재고 알림</h2>
<p style="margin:0 0 16px">${escapeHtml(counts)}</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<thead><tr style="background:#f3f4f6;text-align:left">
<th style="padding:8px">상태</th><th style="padding:8px">상품</th><th style="padding:8px;text-align:right">현재</th><th style="padding:8px;text-align:right">안전재고</th><th style="padding:8px;text-align:right">추천 발주</th>
</tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p style="margin:16px 0 4px"><a href="${escapeHtml(inventoryUrl)}">재고 화면에서 확인하기</a></p>
<p style="margin:0;color:#6b7280;font-size:12px">이 알림은 StockPilot에서 보냈습니다. <a href="${escapeHtml(settingsUrl)}">알림 설정 변경</a></p>
</div>`;

  return { subject, text, html };
}

export function buildTestEmail(siteUrl: string): { subject: string; text: string; html: string } {
  const settingsUrl = `${siteUrl}/settings`;
  return {
    subject: "[StockPilot] 테스트 메일",
    text: `StockPilot 재고 알림 테스트 메일입니다. 이 메일이 보이면 알림을 받을 수 있습니다.\n\n알림 설정: ${settingsUrl}`,
    html: `<div style="font-family:sans-serif;color:#111827"><h2 style="margin:0 0 8px">테스트 메일</h2><p>StockPilot 재고 알림 테스트 메일입니다. 이 메일이 보이면 알림을 받을 수 있습니다.</p><p style="color:#6b7280;font-size:12px"><a href="${escapeHtml(settingsUrl)}">알림 설정</a></p></div>`,
  };
}
