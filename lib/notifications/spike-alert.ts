import { formatPerDay, formatRatio, SPIKE_RATIO, SPIKE_RECENT_DAYS, type SalesSpike } from "@/lib/inventory/spike";
import { escapeHtml, oneLine } from "./stock-alert";

/** PHASE 9: "최근 3일 판매가 평소의 2배 이상" e-mail (pure function). */

export type SpikeAlertItem = SalesSpike & {
  name: string;
  optionName: string | null;
  sku: string;
  currentStock: number;
};

const SUBJECT_NAME_MAX = 30;

export function spikeSummary(s: SalesSpike): string {
  return s.ratio === null
    ? `평소엔 거의 안 팔리다가 최근 ${SPIKE_RECENT_DAYS}일 ${s.recentUnits}개 (${formatPerDay(s.recentDaily)})`
    : `평소 ${formatPerDay(s.usualDaily)} → 최근 ${formatPerDay(s.recentDaily)} (${formatRatio(s.ratio)})`;
}

export function spikeDaysLeft(s: SalesSpike): string {
  const now = s.daysLeftNow === 0 ? "지금 속도면 오늘 품절될 수 있어요" : `지금 속도면 약 ${s.daysLeftNow}일 후 품절`;
  return s.daysLeftUsual === null ? now : `${now} (평소 속도면 ${s.daysLeftUsual}일)`;
}

/** One e-mail for all products that started spiking in one check. Biggest jump first. */
export function buildSalesSpikeEmail(items: SpikeAlertItem[], siteUrl: string): { subject: string; text: string; html: string } {
  if (items.length === 0) throw new Error("NO_SPIKE_ITEMS");
  const sorted = [...items].sort((a, b) => (b.ratio ?? Infinity) - (a.ratio ?? Infinity) || a.name.localeCompare(b.name, "ko"));

  const first = oneLine(sorted[0].name);
  const firstShort = first.length > SUBJECT_NAME_MAX ? `${first.slice(0, SUBJECT_NAME_MAX)}…` : first;
  const subject =
    sorted.length === 1 ? `[StockPilot] 판매 급증: ${firstShort}` : `[StockPilot] 판매 급증: ${firstShort} 외 ${sorted.length - 1}개`;

  const intro = `최근 ${SPIKE_RECENT_DAYS}일 동안 평소보다 ${SPIKE_RATIO}배 이상 팔린 상품이 ${sorted.length}개 있어요. 재고가 예상보다 빨리 떨어질 수 있으니 확인해 주세요.`;
  const note = "추천 발주량은 최근 30일 평균으로 계산합니다. 일시적인 급증일 수도 있으니 판매 상황을 보고 발주량을 정해 주세요.";
  const inventoryUrl = `${siteUrl}/inventory`;
  const settingsUrl = `${siteUrl}/settings`;
  const label = (i: SpikeAlertItem) => (i.optionName ? `${oneLine(i.name)} (${oneLine(i.optionName)})` : oneLine(i.name));

  const text = [
    intro,
    "",
    ...sorted.map((i) => `- ${label(i)} / SKU ${oneLine(i.sku)} / ${spikeSummary(i)} / 현재 재고 ${i.currentStock}개 · ${spikeDaysLeft(i)}`),
    "",
    note,
    `재고 화면: ${inventoryUrl}`,
    `알림 설정 변경: ${settingsUrl}`,
  ].join("\n");

  const rows = sorted
    .map(
      (i) => `<tr>
<td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(label(i))}<br><span style="color:#6b7280;font-size:12px">SKU ${escapeHtml(oneLine(i.sku))}</span></td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#b45309;font-weight:600">${escapeHtml(spikeSummary(i))}</td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right">${i.currentStock}</td>
<td style="padding:8px;border-bottom:1px solid #e5e7eb">${escapeHtml(spikeDaysLeft(i))}</td>
</tr>`,
    )
    .join("\n");

  const html = `<div style="font-family:sans-serif;color:#111827;max-width:640px">
<h2 style="margin:0 0 8px">판매 급증 알림</h2>
<p style="margin:0 0 16px">${escapeHtml(intro)}</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<thead><tr style="background:#f3f4f6;text-align:left">
<th style="padding:8px">상품</th><th style="padding:8px">판매 변화</th><th style="padding:8px;text-align:right">현재 재고</th><th style="padding:8px">품절까지</th>
</tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p style="margin:16px 0 4px;color:#374151;font-size:13px">${escapeHtml(note)}</p>
<p style="margin:8px 0 4px"><a href="${escapeHtml(inventoryUrl)}">재고 화면에서 확인하기</a></p>
<p style="margin:0;color:#6b7280;font-size:12px">이 알림은 StockPilot에서 보냈습니다. <a href="${escapeHtml(settingsUrl)}">알림 설정 변경</a></p>
</div>`;

  return { subject, text, html };
}
