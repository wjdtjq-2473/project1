import { z } from "zod";
import { MAX_STOCK, moneyField } from "./validation";

/*
 * "쿠팡 옵션으로 상품 한 번에 만들기" — input rules (pure, no I/O).
 *
 * Each picked Coupang option becomes one product that is linked to that
 * option by its own row id (and so by its vendor_item_id). Nothing is ever
 * matched by product name.
 */

export const BULK_MAX_ROWS = 100;

/** Internal SKU for a product made from a Coupang option. */
export const skuForVendorItem = (vendorItemId: string) => `CP-${vendorItemId}`.slice(0, 100);

const intIn = (label: string, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v ?? "").trim().replace(/,/g, ""))
    .refine((v) => v !== "", `${label}을(를) 입력해 주세요.`)
    .refine((v) => /^\d+$/.test(v), `${label}은(는) 0 이상의 정수로 입력해 주세요.`)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `${label}은(는) ${min.toLocaleString("ko-KR")}~${max.toLocaleString("ko-KR")} 사이로 입력해 주세요.`);

const shared = z.object({
  safetyStock: intIn("안전 재고", 0, 1_000_000),
  leadTimeDays: intIn("리드타임", 0, 365),
});

const row = z.object({
  stock: intIn("현재 재고", 0, MAX_STOCK),
  salePrice: moneyField("판매가"),
  unitCost: moneyField("매입 단가"),
});

export type BulkRow = { itemId: string; stock: number; salePrice: number | null; unitCost: number | null };
export type BulkParse =
  | { ok: true; safetyStock: number; leadTimeDays: number; rows: BulkRow[] }
  | { ok: false; message?: string; fieldErrors: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `values` holds the form fields (stock_<id>, price_<id>, cost_<id>,
 * safetyStock, leadTimeDays); `picked` the checked option ids.
 */
export function parseBulkForm(values: Record<string, string>, picked: string[]): BulkParse {
  const ids = [...new Set(picked)];
  if (ids.length === 0) return { ok: false, message: "만들 상품을 하나 이상 골라 주세요.", fieldErrors: {} };
  if (ids.length > BULK_MAX_ROWS) return { ok: false, message: `한 번에 ${BULK_MAX_ROWS}개까지 만들 수 있습니다.`, fieldErrors: {} };
  if (!ids.every((id) => UUID.test(id))) return { ok: false, message: "잘못된 요청입니다. 화면을 새로고침해 주세요.", fieldErrors: {} };

  const fieldErrors: Record<string, string> = {};
  const s = shared.safeParse({ safetyStock: values.safetyStock, leadTimeDays: values.leadTimeDays });
  if (!s.success) for (const i of s.error.issues) fieldErrors[String(i.path[0])] ??= i.message;

  const rows: BulkRow[] = [];
  for (const id of ids) {
    const r = row.safeParse({ stock: values[`stock_${id}`], salePrice: values[`price_${id}`], unitCost: values[`cost_${id}`] });
    if (!r.success) {
      for (const i of r.error.issues) {
        const key = { stock: "stock", salePrice: "price", unitCost: "cost" }[String(i.path[0])] ?? "stock";
        fieldErrors[`${key}_${id}`] ??= i.message;
      }
      continue;
    }
    rows.push({ itemId: id, ...r.data });
  }
  if (Object.keys(fieldErrors).length > 0 || !s.success) {
    return { ok: false, message: "입력한 내용을 확인해 주세요.", fieldErrors };
  }
  return { ok: true, safetyStock: s.data.safetyStock, leadTimeDays: s.data.leadTimeDays, rows };
}
