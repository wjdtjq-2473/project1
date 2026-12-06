import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CoupangError } from "./errors";
import { assertVendorId, buildQuery, createCoupangClient, type FetchLike, isAllowedPath } from "./http";
import { idString, parseJsonKeepingBigInts } from "./json";
import { createLiveProvider, mapOrderSheets, mapProductDetail, mapReturnRequests } from "./live";
import { buildAuthorization, signedDate } from "./signing";

/** Official response examples copied from Coupang's docs (see _source in each file). */
const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/coupang/${name}.json`, "utf8")) as { response: Record<string, unknown> }).response;

const creds = { vendorId: "A00012345", accessKey: "test-access", secretKey: "test-secret" };

describe("HMAC signing (official example logic)", () => {
  it("formats signed-date as yyMMddTHHmmssZ in UTC", () => {
    expect(signedDate(new Date("2026-12-06T07:05:09.987Z"))).toBe("261206T070509Z");
  });

  it("matches the official Python example's computation", () => {
    // Expected value computed with the docs' Python code (hmac.new(secret, datetime+method+path+query, sha256).hexdigest()).
    const auth = buildAuthorization({
      method: "GET",
      path: "/v2/providers/openapi/apis/api/v4/vendors/A00012345/returnRequests",
      query: "createdAtFrom=2018-08-08&createdAtTo=2018-08-08&status=UC",
      accessKey: "test-access",
      secretKey: "test-secret",
      now: new Date("2026-12-06T07:05:09Z"),
    });
    expect(auth).toBe(
      "CEA algorithm=HmacSHA256, access-key=test-access, signed-date=261206T070509Z, signature=33949b412cbe752d3b7b11dcca89372747aa5b10b49b7eefdb9c2fc2fae607a6",
    );
    expect(auth).not.toContain("test-secret");
  });

  it("encodes '+' but keeps ':' like the docs' example (2025-07-15%2B09:00)", () => {
    expect(buildQuery([["createdAtFrom", "2025-07-15+09:00"], ["status", "INSTRUCT"]])).toBe("createdAtFrom=2025-07-15%2B09:00&status=INSTRUCT");
  });
});

describe("JSON with big integers", () => {
  it("keeps 16+ digit ids exact (official sample shipmentBoxId 123456789012345680)", () => {
    const parsed = parseJsonKeepingBigInts('{"a":123456789012345680,"b":"x 1234567890123456789 y","c":-5,"d":1.5e3}') as Record<string, unknown>;
    expect(parsed).toEqual({ a: "123456789012345680", b: "x 1234567890123456789 y", c: -5, d: 1500 });
    expect(idString(parsed.a)).toBe("123456789012345680");
  });
});

describe("read-only client", () => {
  it("allows only the documented read paths", () => {
    expect(isAllowedPath("/v2/providers/openapi/apis/api/v5/vendors/A00012345/ordersheets")).toBe(true);
    expect(isAllowedPath("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/123")).toBe(true);
    // Stock / price / sale status changes must be impossible.
    expect(isAllowedPath("/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/1/quantities/5")).toBe(false);
    expect(isAllowedPath("/v2/providers/openapi/apis/api/v4/vendors/A00012345/ordersheets/acknowledgement")).toBe(false);
    expect(isAllowedPath("/v2/providers/openapi/apis/api/v5/vendors/../ordersheets")).toBe(false);
  });

  it("rejects vendor ids that could alter the URL", () => {
    expect(assertVendorId("A00012345")).toBe("A00012345");
    expect(() => assertVendorId("A001/../x")).toThrow(CoupangError);
  });

  function fakeFetch(responses: { status: number; body: string; headers?: Record<string, string> }[]) {
    const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
    const fn: FetchLike = async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers });
      const r = responses.shift();
      if (!r) throw new Error("no more responses");
      return { status: r.status, headers: { get: (n) => r.headers?.[n.toLowerCase()] ?? null }, text: async () => r.body };
    };
    return { fn, calls };
  }

  it("sends GET with Authorization, X-Requested-By and signs the exact query sent", async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: '{"code":"SUCCESS","data":[]}' }]);
    const c = createCoupangClient(creds, { fetch: fn, now: () => new Date("2026-12-06T07:05:09Z") });
    await c.get("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", [["vendorId", "A00012345"], ["maxPerPage", 1]]);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toBe("https://api-gateway.coupang.com/v2/providers/seller_api/apis/api/v1/marketplace/seller-products?vendorId=A00012345&maxPerPage=1");
    expect(calls[0].headers["X-Requested-By"]).toBe("A00012345");
    expect(calls[0].headers.Authorization).toBe(
      buildAuthorization({
        method: "GET",
        path: "/v2/providers/seller_api/apis/api/v1/marketplace/seller-products",
        query: "vendorId=A00012345&maxPerPage=1",
        accessKey: "test-access",
        secretKey: "test-secret",
        now: new Date("2026-12-06T07:05:09Z"),
      }),
    );
  });

  it("retries 429 / 5xx with backoff, then gives a safe api error", async () => {
    const waits: number[] = [];
    const { fn, calls } = fakeFetch([
      { status: 429, body: "slow down", headers: { "retry-after": "2" } },
      { status: 503, body: "oops" },
      { status: 200, body: '{"code":"SUCCESS","data":[]}' },
    ]);
    const c = createCoupangClient(creds, { fetch: fn, sleep: async (ms) => void waits.push(ms) });
    await c.get("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", []);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([2000, 2000]);

    const failing = fakeFetch([{ status: 500, body: "secret-ish body" }, { status: 500, body: "x" }, { status: 500, body: "x" }]);
    const c2 = createCoupangClient(creds, { fetch: failing.fn, sleep: async () => {} });
    const err = (await c2.get("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", []).catch((e: unknown) => e)) as Error;
    expect(err).toMatchObject({ kind: "api" });
    expect(err.message).not.toContain("secret-ish");
  });

  it("maps 401 to auth and 403 'Not allowed IP' to the IP message, without retrying", async () => {
    const a = fakeFetch([{ status: 401, body: "Unauthorized" }]);
    await expect(createCoupangClient(creds, { fetch: a.fn }).get("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", [])).rejects.toMatchObject({ kind: "auth" });
    const b = fakeFetch([{ status: 403, body: '{"code":403,"message":"[FORBIDDEN] Not allowed IP"}' }]);
    await expect(createCoupangClient(creds, { fetch: b.fn }).get("/v2/providers/seller_api/apis/api/v1/marketplace/seller-products", [])).rejects.toMatchObject({ kind: "ip" });
    expect(a.calls.length + b.calls.length).toBe(2);
  });

  it("refuses paths outside the allow-list before any request", async () => {
    const { fn, calls } = fakeFetch([]);
    const c = createCoupangClient(creds, { fetch: fn });
    await expect(c.get("/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/1/quantities/5", [])).rejects.toThrow("COUPANG_PATH_NOT_ALLOWED");
    expect(calls).toHaveLength(0);
  });
});

describe("mapping official response examples", () => {
  it("product detail → options with vendorItemId", () => {
    expect(mapProductDetail(fixture("seller-product-detail"))).toEqual([
      { sellerProductId: "123459542", vendorItemId: "4279191312", productName: "test_클렌징오일_관리용_상품명", optionName: "200ml_1개_(변경될수있음)" },
      { sellerProductId: "123459542", vendorItemId: "4279191317", productName: "test_클렌징오일_관리용_상품명", optionName: "200ml_2개(변경될 수 있음)" },
    ]);
  });

  it("order sheet → one delivered line, no personal data", () => {
    const res = fixture("ordersheets");
    const { orders, skippedLines } = mapOrderSheets(res.data as unknown[]);
    expect(skippedLines).toBe(0);
    expect(orders).toEqual([
      {
        orderId: "22000009546234",
        orderedAt: "2025-01-15T22:17:13.973Z",
        rawStatus: "FINAL_DELIVERY",
        lines: [
          { lineId: "64253897***6401429:3242596358", vendorItemId: "3242596358", quantity: 1, canceledQuantity: 0, status: "delivered", rawStatus: "FINAL_DELIVERY" },
        ],
      },
    ]);
    const json = JSON.stringify(orders);
    const box = (res.data as Record<string, Record<string, string>>[])[0];
    expect(json).not.toContain(box.receiver.name);
    expect(json).not.toContain(box.orderer.name);
  });

  it("partial and full cancels from shippingCount / cancelCount", () => {
    const box = (count: number, cancel: number, extra: Record<string, unknown> = {}) => ({
      shipmentBoxId: 1,
      orderId: 2,
      orderedAt: "2026-12-01T10:00:00+09:00",
      status: "INSTRUCT",
      orderItems: [{ vendorItemId: 3, shippingCount: count, cancelCount: cancel, holdCountForCancel: 1, ...extra }],
    });
    expect(mapOrderSheets([box(3, 1)]).orders[0].lines[0]).toMatchObject({ quantity: 3, canceledQuantity: 1, status: "preparing" });
    expect(mapOrderSheets([box(2, 2)]).orders[0].lines[0]).toMatchObject({ quantity: 2, canceledQuantity: 2, status: "canceled" });
    expect(mapOrderSheets([box(2, 0, { canceled: true })]).orders[0].lines[0]).toMatchObject({ canceledQuantity: 2, status: "canceled" });
    expect(mapOrderSheets([{ ...box(1, 0), status: "SOMETHING_NEW" }]).skippedLines).toBe(1);
  });

  it("return request example → return_requested change; returned wins; cancels add up", () => {
    expect(mapReturnRequests(fixture("return-requests").data as unknown[])).toEqual([
      { orderId: "28000008707838", vendorItemId: "3187044096", kind: "return_requested", count: 1 },
    ]);
    const receipt = (id: number, type: string, status: string, count: number) => ({
      receiptId: id, orderId: 9, receiptType: type, receiptStatus: status, returnItems: [{ vendorItemId: 7, cancelCount: count }],
    });
    expect(
      mapReturnRequests([
        receipt(1, "RETURN", "RETURNS_UNCHECKED", 1),
        receipt(2, "RETURN", "RETURNS_COMPLETED", 1),
        receipt(3, "CANCEL", "", 1),
        receipt(4, "CANCEL", "", 2),
        receipt(4, "CANCEL", "", 2), // same receipt seen twice
      ]),
    ).toEqual([
      { orderId: "9", vendorItemId: "7", kind: "returned", count: 1 },
      { orderId: "9", vendorItemId: "7", kind: "cancel", count: 3 },
    ]);
  });
});

describe("live provider calls", () => {
  it("queries every order sheet status separately and follows nextToken", async () => {
    const urls: string[] = [];
    const fetch: FetchLike = async (url) => {
      urls.push(url);
      const page2 = url.includes("nextToken=");
      const body = url.includes("status=ACCEPT") && !page2 ? { code: 200, data: [], nextToken: "448537989" } : { code: 200, data: [], nextToken: "" };
      return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
    };
    const p = createLiveProvider({ fetch });
    await p.listOrders(creds, { from: new Date("2026-11-06T00:00:00Z"), to: new Date("2026-12-06T00:00:00Z") });
    const statuses = urls.map((u) => new URL(u).searchParams.get("status"));
    expect(statuses).toEqual(["ACCEPT", "ACCEPT", "INSTRUCT", "DEPARTURE", "DELIVERING", "FINAL_DELIVERY", "NONE_TRACKING"]);
    expect(urls[0]).toContain("createdAtFrom=2026-11-06%2B09:00&createdAtTo=2026-12-06%2B09:00");
    expect(urls[1]).toContain("nextToken=448537989");
  });
});
