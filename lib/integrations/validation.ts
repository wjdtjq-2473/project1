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
  })
  .refine((v) => (v.accessKey === "") === (v.secretKey === ""), {
    message: "Access Key와 Secret Key를 함께 입력해 주세요.",
    path: ["secretKey"],
  });

export type ConnectionInput = z.infer<typeof connectionSchema>;

export const uuidSchema = z.uuid();

/** Word the user types to confirm deleting test data. */
export const PURGE_CONFIRM_WORD = "삭제";
