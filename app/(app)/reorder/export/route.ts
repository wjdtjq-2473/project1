import { getCurrentUser } from "@/lib/auth/session";
import { getReorderRows } from "@/lib/data/reorder";
import { STATUS_LABELS } from "@/lib/inventory/calc";
import { parseReorderFilter } from "@/lib/reorder/build";
import { type CsvCell, toCsv } from "@/lib/reorder/csv";

/** Downloads the reorder list as CSV. Only the signed-in user's own data. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("로그인이 필요합니다.", { status: 401, headers: { "Cache-Control": "no-store" } });

  const filter = parseReorderFilter(new URL(request.url).searchParams.get("filter") ?? undefined);
  let rows;
  try {
    ({ rows } = await getReorderRows(user.id, filter));
  } catch (err) {
    console.error("[reorder] export failed", err instanceof Error ? err.message : "unknown");
    return new Response("내보내지 못했습니다. 잠시 후 다시 시도해 주세요.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
  const table: CsvCell[][] = [
    ["상품명", "옵션", "SKU", "상태", "현재 재고", "안전 재고", "하루 평균 판매", "품절까지(일)", "리드타임(일)", "추천 발주량", "매입 단가(원)", "예상 금액(원)"],
    ...rows.map(({ product: p, forecast: f, estimatedCost }) => [
      p.name,
      p.option_name,
      p.sku,
      STATUS_LABELS[f.status],
      p.current_stock,
      p.safety_stock,
      round1(f.dailyAverage),
      f.daysOfCover,
      p.lead_time_days,
      f.recommendedQty,
      p.unit_cost,
      estimatedCost,
    ]),
  ];

  const kstDate = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const filename = `stockpilot-reorder-${kstDate}.csv`;
  return new Response(toCsv(table), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(`발주추천-${kstDate}.csv`)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
