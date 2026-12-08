import { z } from "zod";

const intField = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label}을(를) 입력해 주세요.`)
    .regex(/^-?\d+$/, `${label}은(는) 정수로 입력해 주세요.`)
    .transform(Number)
    .pipe(
      z
        .number()
        .int()
        .min(min, `${label}은(는) ${min.toLocaleString("ko-KR")} 이상이어야 합니다.`)
        .max(max, `${label}은(는) ${max.toLocaleString("ko-KR")} 이하여야 합니다.`),
    );

// Visible characters only; no control characters.
const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label}은(는) ${max}자 이하로 입력해 주세요.`)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), `${label}에 사용할 수 없는 문자가 있습니다.`);

export const MAX_STOCK = 10_000_000;

/** Optional won amount ("" = not entered). Commas are allowed. */
export const moneyField = (label: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v === "" || /^\d{1,10}(\.\d{1,2})?$/.test(v.replace(/,/g, "")), `${label}는 0 이상의 숫자로 입력해 주세요 (소수점 2자리까지).`)
    .transform((v) => (v === "" ? null : Number(v.replace(/,/g, ""))));

const productBase = z.object({
  name: text("상품명", 200).pipe(z.string().min(1, "상품명을 입력해 주세요.")),
  sku: text("SKU", 100)
    .pipe(z.string().min(1, "내부 SKU를 입력해 주세요."))
    .refine((v) => !/\s/.test(v), "SKU에는 공백을 넣을 수 없습니다."),
  optionName: text("옵션명", 200),
  safetyStock: intField("안전 재고", 0, 1_000_000),
  leadTimeDays: intField("리드타임", 0, 365),
  unitCost: moneyField("매입 단가"),
  salePrice: moneyField("판매가"),
  status: z.enum(["active", "inactive"], { error: "상품 상태를 선택해 주세요." }),
});

export const createProductSchema = productBase.extend({
  initialStock: intField("초기 재고", 0, MAX_STOCK),
  // Set when the product is created from a synced Coupang option.
  coupangItemId: z
    .string()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.uuid("쿠팡 옵션 정보가 올바르지 않습니다.").optional()),
});

export const updateProductSchema = productBase;

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const stockAdjustSchema = z
  .object({
    mode: z.enum(["delta", "set"], { error: "조정 방식을 선택해 주세요." }),
    quantity: z
      .string()
      .trim()
      .min(1, "수량을 입력해 주세요.")
      .regex(/^[+-]?\d+$/, "수량은 정수로 입력해 주세요.")
      .transform(Number),
    note: text("메모", 200),
    eventKey: z.uuid("잘못된 요청입니다. 화면을 새로고침해 주세요."),
  })
  .superRefine((v, ctx) => {
    if (v.mode === "delta") {
      if (v.quantity === 0) ctx.addIssue({ code: "custom", path: ["quantity"], message: "0이 아닌 수량을 입력해 주세요." });
      if (Math.abs(v.quantity) > MAX_STOCK)
        ctx.addIssue({ code: "custom", path: ["quantity"], message: "한 번에 조정할 수 있는 수량을 넘었습니다." });
    } else if (v.quantity < 0 || v.quantity > MAX_STOCK) {
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "실사 재고는 0 이상의 수량으로 입력해 주세요." });
    }
  });

export const productIdSchema = z.uuid();

/** Product list query parameters (from the URL). Invalid values fall back to defaults. */
export const productListQuerySchema = z.object({
  q: z
    .string()
    .optional()
    .transform((v) => sanitizeSearch(v ?? "")),
  status: z.enum(["all", "active", "inactive"]).catch("all").default("all"),
  stock: z.enum(["all", "out", "low", "ok"]).catch("all").default("all"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});

export type ProductListQuery = z.infer<typeof productListQuerySchema>;

/**
 * Search text is embedded in a PostgREST filter expression, so strip the
 * characters that have meaning there (, . ( ) * % \ :) and limit length.
 */
export function sanitizeSearch(raw: string): string {
  return raw
    .replace(/[,.()*%\\:"']/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
}
