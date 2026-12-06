import { createHash, timingSafeEqual } from "node:crypto";

/**
 * True when `header` is exactly "Bearer <expected>". Compares SHA-256
 * digests with timingSafeEqual, so the time taken does not reveal how much
 * of the secret matched (and lengths never differ).
 */
export function bearerMatches(header: string | null, expected: string): boolean {
  if (!header || !header.startsWith("Bearer ")) return false;
  const given = createHash("sha256").update(header.slice(7)).digest();
  const want = createHash("sha256").update(expected).digest();
  return timingSafeEqual(given, want);
}
