/** Route groups used by the proxy and auth helpers. */
export const PROTECTED_PREFIXES = [
  "/dashboard",
  "/products",
  "/inventory",
  "/reorder",
  "/orders",
  "/integrations",
  "/settings",
  "/billing",
  "/setup",
] as const;

/** Pages a signed-in user does not need (they are sent to the dashboard). */
export const GUEST_ONLY_PATHS = ["/login", "/signup", "/forgot-password"] as const;

export const DEFAULT_AFTER_LOGIN = "/dashboard";

function matchesPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isProtectedPath(pathname: string) {
  return PROTECTED_PREFIXES.some((p) => matchesPrefix(pathname, p));
}

export function isGuestOnlyPath(pathname: string) {
  return GUEST_ONLY_PATHS.some((p) => matchesPrefix(pathname, p));
}

/**
 * Only allow same-site relative redirects such as "/products?q=1".
 * Blocks open redirects like "//evil.com", "/\\evil.com" or "https://evil.com".
 */
export function safeRedirectPath(value: unknown, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, "http://stockpilot.local");
    if (parsed.origin !== "http://stockpilot.local") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
