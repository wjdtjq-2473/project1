import { coupangError } from "./errors";
import { parseJsonKeepingBigInts } from "./json";
import { buildAuthorization } from "./signing";
import type { CoupangCredentials } from "./types";

/**
 * Minimal Coupang Open API client. READ-ONLY by construction:
 * - only GET, and
 * - only paths on ALLOWED_PATHS (product list/detail, order sheets, return
 *   requests). Anything that could change stock, price, sales status or an
 *   order is impossible to send from here.
 * Credentials and response bodies never appear in errors or logs.
 */
export const COUPANG_HOST = "https://api-gateway.coupang.com";

const VENDOR = "[A-Za-z0-9]{1,20}";
const ALLOWED_PATHS: RegExp[] = [
  /^\/v2\/providers\/seller_api\/apis\/api\/v1\/marketplace\/seller-products$/,
  /^\/v2\/providers\/seller_api\/apis\/api\/v1\/marketplace\/seller-products\/\d{1,20}$/,
  new RegExp(`^/v2/providers/openapi/apis/api/v5/vendors/${VENDOR}/ordersheets$`),
  new RegExp(`^/v2/providers/openapi/apis/api/v6/vendors/${VENDOR}/returnRequests$`),
];

export function isAllowedPath(path: string): boolean {
  return ALLOWED_PATHS.some((re) => re.test(path));
}

/** Vendor IDs go into URL paths, so only plain letters and digits are accepted. */
export function assertVendorId(vendorId: string): string {
  if (!new RegExp(`^${VENDOR}$`).test(vendorId)) throw coupangError("auth");
  return vendorId;
}

/**
 * Query string encoding. The order-sheet docs show dates like
 * "2025-07-15%2B09:00" ("+" encoded, ":" kept), so ":" is left as is.
 * The SAME string is signed and sent.
 */
export function buildQuery(params: [string, string | number][]): string {
  return params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v)).replace(/%3A/gi, ":")}`)
    .join("&");
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export type ClientOptions = {
  fetch?: FetchLike;
  /** Per-attempt timeout. Large lists (orders, returns) get the extended value. */
  timeoutMs?: number;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createCoupangClient(credentials: CoupangCredentials, options: ClientOptions = {}) {
  const doFetch = options.fetch ?? (fetch as unknown as FetchLike);
  const sleep = options.sleep ?? defaultSleep;
  const maxAttempts = options.maxAttempts ?? 3;
  const vendorId = assertVendorId(credentials.vendorId);

  /** GET `path?query`, returning parsed JSON. Retries 429 / 5xx / network errors with backoff. */
  async function get(path: string, params: [string, string | number][], opts: { extendedTimeout?: boolean } = {}): Promise<unknown> {
    if (!isAllowedPath(path)) throw new Error("COUPANG_PATH_NOT_ALLOWED");
    const query = buildQuery(params);
    const timeoutMs = options.timeoutMs ?? (opts.extendedTimeout ? 95_000 : 30_000);

    for (let attempt = 1; ; attempt++) {
      const headers: Record<string, string> = {
        Authorization: buildAuthorization({
          method: "GET",
          path,
          query,
          accessKey: credentials.accessKey,
          secretKey: credentials.secretKey,
          now: options.now?.(),
        }),
        "Content-Type": "application/json;charset=UTF-8",
        "X-Requested-By": vendorId,
      };
      // From the official timeout FAQ, for responses that can be large.
      if (opts.extendedTimeout) headers["X-EXTENDED-TIMEOUT"] = "90000";

      let status: number;
      let body = "";
      let retryAfter: string | null = null;
      try {
        const res = await doFetch(`${COUPANG_HOST}${path}${query ? `?${query}` : ""}`, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = res.status;
        retryAfter = res.headers.get("retry-after");
        body = await res.text();
      } catch {
        status = 0; // network error or timeout
      }

      if (status >= 200 && status < 300) {
        try {
          return parseJsonKeepingBigInts(body);
        } catch {
          throw coupangError("api");
        }
      }
      if (status === 401) throw coupangError("auth");
      if (status === 403) throw coupangError(/not allowed ip/i.test(body) ? "ip" : "auth");
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt >= maxAttempts) throw coupangError("api");
      const waitSec = Number(retryAfter);
      await sleep(Number.isFinite(waitSec) && waitSec > 0 ? Math.min(waitSec, 30) * 1000 : 1000 * 2 ** (attempt - 1));
    }
  }

  return { vendorId, get };
}

export type CoupangClient = ReturnType<typeof createCoupangClient>;
