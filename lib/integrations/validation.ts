import { z } from "zod";

// Printable ASCII without spaces. We do NOT assume any Coupang-specific
// format (length, prefix) until it is verified in the official docs.
const token = (label: string, max: number) =>
  z
    .string()
    .trim()
    .max(max, `${label}은(는) ${max}자 이하로 입력해 주세요.`)
    .refine((v) => /^[\x21-\x7e]*$/.test(v), `${label}에는 공백이나 한글을 넣을 수 없습니다.`);

/**
 * Keys may be left blank to keep the ones already saved (checked on the
 * server). If one key is entered, both must be entered.
 */
export const connectionSchema = z
  .object({
    vendorId: token("Vendor ID", 50).pipe(z.string().min(1, "Vendor ID를 입력해 주세요.")),
    accessKey: token("Access Key", 200),
    secretKey: token("Secret Key", 200),
    /** Optional "yyyy-mm-dd": the key's expiry date shown in Coupang WING. */
    keyExpiresAt: z
      .string()
      .trim()
      .refine((v) => v === "" || isPlausibleExpiry(v), "만료일은 오늘부터 1년 이내의 날짜로 입력해 주세요.")
      .default(""),
  })
  .refine((v) => (v.accessKey === "") === (v.secretKey === ""), {
    message: "Access Key와 Secret Key를 함께 입력해 주세요.",
    path: ["secretKey"],
  });

/** Coupang keys are valid for 180 days; accept dates from today up to a year ahead. */
export const KEY_VALID_DAYS = 180;

function isPlausibleExpiry(v: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00+09:00`);
  if (!Number.isFinite(t) || new Date(t + 9 * 3_600_000).toISOString().slice(0, 10) !== v) return false;
  const day = 86_400_000;
  return t >= now.getTime() - 2 * day && t <= now.getTime() + 366 * day;
}

/** Days left until the key expires (Korea time), negative once expired. */
export function daysUntilExpiry(expiresAt: string, now: Date = new Date()): number {
  const end = Date.parse(`${expiresAt}T23:59:59+09:00`);
  return Math.floor((end - now.getTime()) / 86_400_000);
}

export type ConnectionInput = z.infer<typeof connectionSchema>;

export const uuidSchema = z.uuid();

/** Word the user types to confirm deleting test data. */
export const PURGE_CONFIRM_WORD = "삭제";
