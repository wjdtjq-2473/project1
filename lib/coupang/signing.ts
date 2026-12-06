import { createHmac } from "node:crypto";

/**
 * Coupang Open API HMAC signature, exactly as in the official examples:
 * https://developers.coupang.com/ko/getting-started/creating-hmac-signature
 *
 *   datetime  = yyMMdd'T'HHmmss'Z'  (GMT+0)
 *   message   = datetime + method + path + query   (no separators, no "?")
 *   signature = hex(HMAC-SHA256(secretKey, message))
 *   header    = "CEA algorithm=HmacSHA256, access-key=..., signed-date=..., signature=..."
 *
 * `query` must be the exact string sent in the URL (already encoded).
 * The secret key never leaves this function.
 */
export function signedDate(now: Date): string {
  const iso = now.toISOString(); // 2026-12-06T07:05:09.123Z (UTC)
  return `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}

export function buildAuthorization(input: {
  method: string;
  path: string;
  query: string;
  accessKey: string;
  secretKey: string;
  now?: Date;
}): string {
  const datetime = signedDate(input.now ?? new Date());
  const message = datetime + input.method + input.path + input.query;
  const signature = createHmac("sha256", input.secretKey).update(message, "utf8").digest("hex");
  return `CEA algorithm=HmacSHA256, access-key=${input.accessKey}, signed-date=${datetime}, signature=${signature}`;
}
