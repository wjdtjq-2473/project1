import { coupangError } from "./errors";
import { type ClientOptions, type CoupangClient, createCoupangClient } from "./http";
import { countValue, idString } from "./json";
import type {
  CoupangCredentials,
  CoupangProvider,
  OrderLineStatus,
  OrderRange,
  ProviderLineChange,
  ProviderOrder,
  ProviderOrderLine,
  ProviderProductItem,
} from "./types";

/*
 * Real Coupang Open API provider (beta, read-only).
 * Every path, parameter and field below comes from the official docs; see
 * docs/COUPANG_API_NOTES.md for the source of each one. Fields the docs do
 * not define are never relied on. Buyer personal data (names, phones,
 * addresses) in the responses is never read.
 */

const PRODUCTS_PATH = "/v2/providers/seller_api/apis/api/v1/marketplace/seller-products";
const ordersheetsPath = (vendorId: string) => `/v2/providers/openapi/apis/api/v5/vendors/${vendorId}/ordersheets`;
const returnRequestsPath = (vendorId: string) => `/v2/providers/openapi/apis/api/v6/vendors/${vendorId}/returnRequests`;

/** Order sheet statuses (official table). Each must be queried separately. */
export const ORDERSHEET_STATUS: Record<string, OrderLineStatus> = {
  ACCEPT: "paid", // 결제완료
  INSTRUCT: "preparing", // 상품준비중
  DEPARTURE: "shipping", // 배송지시
  DELIVERING: "shipping", // 배송중
  FINAL_DELIVERY: "delivered", // 배송완료
  NONE_TRACKING: "shipping", // 업체 직접 배송(추적불가): delivery cannot be confirmed
};

/** Return request statuses (query parameter `status`). */
const RETURN_QUERY_STATUSES = ["RU", "UC", "PR", "CC"] as const;

const MAX_PAGES = 500;
const ORDER_WINDOW_DAYS = 31; // "최대 31일까지 조회 가능"
const RETURN_WINDOW_DAYS = 7; // timeFrame search; the docs' example spans 7 days
const KST_MS = 9 * 3_600_000;

type Json = Record<string, unknown>;
const asObj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** "yyyy-MM-dd" in Korea time. */
function kstDate(d: Date): string {
  return new Date(d.getTime() + KST_MS).toISOString().slice(0, 10);
}
/** "yyyy-MM-ddTHH:mm" in Korea time. */
function kstMinute(d: Date): string {
  return new Date(d.getTime() + KST_MS).toISOString().slice(0, 16);
}

function windows(range: OrderRange, days: number): OrderRange[] {
  const out: OrderRange[] = [];
  for (let from = range.from.getTime(); from < range.to.getTime(); from += days * 86_400_000) {
    out.push({ from: new Date(from), to: new Date(Math.min(range.to.getTime(), from + days * 86_400_000)) });
  }
  return out;
}

function nextTokenOf(body: Json): string | null {
  const t = body.nextToken;
  if (typeof t === "number") return String(t);
  return typeof t === "string" && t.trim() !== "" ? t : null;
}

// ---------------------------------------------------------------------------
// Mapping (pure; unit-tested with the official response examples)
// ---------------------------------------------------------------------------

/** Options of one seller product (상품 조회 → data.items[]). Items without a vendorItemId (not approved yet) are skipped. */
export function mapProductDetail(body: unknown): ProviderProductItem[] {
  const root = asObj(body);
  if (!root || root.code !== "SUCCESS") throw coupangError("api");
  const data = asObj(root.data);
  if (!data) return [];
  const sellerProductId = idString(data.sellerProductId);
  const productName = typeof data.sellerProductName === "string" ? data.sellerProductName : "";
  const out: ProviderProductItem[] = [];
  for (const raw of asArr(data.items)) {
    const item = asObj(raw);
    const vendorItemId = item && idString(item.vendorItemId);
    if (!item || !vendorItemId) continue;
    out.push({
      sellerProductId,
      vendorItemId,
      productName,
      optionName: typeof item.itemName === "string" && item.itemName !== "" ? item.itemName : null,
    });
  }
  return out;
}

/**
 * Order sheets → orders. One line per (shipment box, option):
 *   quantity          = shippingCount
 *   canceledQuantity  = cancelCount (confirmed cancels only; holdCountForCancel is still pending)
 * A line whose whole quantity is canceled becomes status "canceled".
 */
export function mapOrderSheets(sheets: unknown[]): { orders: ProviderOrder[]; skippedLines: number } {
  const byOrder = new Map<string, ProviderOrder>();
  let skippedLines = 0;
  for (const raw of sheets) {
    const box = asObj(raw);
    const orderId = box && idString(box.orderId);
    const orderedAtMs = box && typeof box.orderedAt === "string" ? Date.parse(box.orderedAt) : Number.NaN;
    const rawStatus = box && typeof box.status === "string" ? box.status : null;
    const status = rawStatus ? ORDERSHEET_STATUS[rawStatus] : undefined;
    if (!box || !orderId || !Number.isFinite(orderedAtMs) || !status) {
      skippedLines += asArr(box?.orderItems).length || 1;
      continue;
    }
    const boxId = idString(box.shipmentBoxId);
    let order = byOrder.get(orderId);
    if (!order) {
      order = { orderId, orderedAt: new Date(orderedAtMs).toISOString(), rawStatus, lines: [] };
      byOrder.set(orderId, order);
    }
    for (const rawItem of asArr(box.orderItems)) {
      const item = asObj(rawItem);
      const vendorItemId = item && idString(item.vendorItemId);
      const quantity = item ? countValue(item.shippingCount) : null;
      if (!item || !vendorItemId || !quantity) {
        skippedLines += 1;
        continue;
      }
      const confirmedCancel = Math.min(quantity, countValue(item.cancelCount) ?? 0);
      const fullyCanceled = confirmedCancel >= quantity || item.canceled === true;
      const line: ProviderOrderLine = {
        lineId: boxId ? `${boxId}:${vendorItemId}` : vendorItemId,
        vendorItemId,
        quantity,
        canceledQuantity: fullyCanceled ? quantity : confirmedCancel,
        status: fullyCanceled ? "canceled" : status,
        rawStatus,
      };
      // The same box can show up twice if its status changed between two calls: keep the latest.
      const existing = order.lines.findIndex((l) => l.lineId === line.lineId);
      if (existing >= 0) order.lines[existing] = line;
      else order.lines.push(line);
    }
  }
  return { orders: [...byOrder.values()].filter((o) => o.lines.length > 0), skippedLines };
}

/**
 * Return / cancel receipts → line changes. Counts are summed per
 * (order, option, kind) over distinct receipts; "returned" wins over
 * "return_requested" for the same order and option.
 */
export function mapReturnRequests(receipts: unknown[]): ProviderLineChange[] {
  const seen = new Set<string>();
  const totals = new Map<string, ProviderLineChange>();
  for (const raw of receipts) {
    const r = asObj(raw);
    const receiptId = r && idString(r.receiptId);
    const orderId = r && idString(r.orderId);
    if (!r || !receiptId || !orderId) continue;
    let kind: ProviderLineChange["kind"];
    if (r.receiptType === "CANCEL") kind = "cancel";
    else if (r.receiptType === "RETURN") kind = r.receiptStatus === "RETURNS_COMPLETED" ? "returned" : "return_requested";
    else continue;
    for (const rawItem of asArr(r.returnItems)) {
      const item = asObj(rawItem);
      const vendorItemId = item && idString(item.vendorItemId);
      const count = item ? countValue(item.cancelCount) : null;
      if (!vendorItemId || !count) continue;
      const dedupe = `${receiptId}:${vendorItemId}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const key = `${orderId}:${vendorItemId}:${kind}`;
      const prev = totals.get(key);
      totals.set(key, { orderId, vendorItemId, kind, count: (prev?.count ?? 0) + count });
    }
  }
  const out = [...totals.values()];
  return out.filter(
    (c) => !(c.kind === "return_requested" && out.some((o) => o.kind === "returned" && o.orderId === c.orderId && o.vendorItemId === c.vendorItemId)),
  );
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

async function pagedList(
  client: CoupangClient,
  path: string,
  baseParams: [string, string | number][],
  opts: { extendedTimeout?: boolean; paged: boolean },
): Promise<unknown[]> {
  const rows: unknown[] = [];
  let token: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const params: [string, string | number][] = [...baseParams];
    if (opts.paged && token) params.push(["nextToken", token]);
    const body = asObj(await client.get(path, params, { extendedTimeout: opts.extendedTimeout }));
    if (!body || !Array.isArray(body.data)) throw coupangError("api");
    rows.push(...body.data);
    token = opts.paged ? nextTokenOf(body) : null;
    if (!token) return rows;
  }
  throw coupangError("api"); // more pages than any real seller should have: stop rather than loop
}

export function createLiveProvider(clientOptions: ClientOptions = {}): CoupangProvider {
  const client = (c: CoupangCredentials) => createCoupangClient(c, clientOptions);

  return {
    mode: "live",

    async testConnection(credentials) {
      const c = client(credentials);
      const body = asObj(await c.get(PRODUCTS_PATH, [["vendorId", c.vendorId], ["maxPerPage", 1]]));
      if (!body || body.code !== "SUCCESS") throw coupangError("auth");
    },

    async listProducts(credentials) {
      const c = client(credentials);
      const products: unknown[] = [];
      let token: string | null = null;
      for (let page = 0; page < MAX_PAGES; page++) {
        const params: [string, string | number][] = [["vendorId", c.vendorId], ["maxPerPage", 100]];
        if (token) params.push(["nextToken", token]);
        const body = asObj(await c.get(PRODUCTS_PATH, params));
        if (!body || body.code !== "SUCCESS" || !Array.isArray(body.data)) throw coupangError("api");
        products.push(...body.data);
        token = nextTokenOf(body);
        if (!token) break;
      }
      // The list has no option IDs, so each product's detail is read (one call per product, in order).
      const items: ProviderProductItem[] = [];
      for (const raw of products) {
        const id = idString(asObj(raw)?.sellerProductId);
        if (!id || !/^\d+$/.test(id)) continue;
        items.push(...mapProductDetail(await c.get(`${PRODUCTS_PATH}/${id}`, [])));
      }
      return items;
    },

    async listOrders(credentials, range) {
      const c = client(credentials);
      const sheets: unknown[] = [];
      for (const w of windows(range, ORDER_WINDOW_DAYS)) {
        for (const status of Object.keys(ORDERSHEET_STATUS)) {
          sheets.push(
            ...(await pagedList(
              c,
              ordersheetsPath(c.vendorId),
              [
                ["createdAtFrom", `${kstDate(w.from)}+09:00`],
                ["createdAtTo", `${kstDate(w.to)}+09:00`],
                ["status", status],
                ["maxPerPage", 50],
              ],
              { extendedTimeout: true, paged: true },
            )),
          );
        }
      }
      return mapOrderSheets(sheets).orders;
    },

    async listOrderChanges(credentials, range) {
      const c = client(credentials);
      const receipts: unknown[] = [];
      for (const w of windows(range, RETURN_WINDOW_DAYS)) {
        const base: [string, string | number][] = [
          ["searchType", "timeFrame"],
          ["createdAtFrom", kstMinute(w.from)],
          ["createdAtTo", kstMinute(w.to)],
        ];
        // Cancels: status must be left out (official note).
        receipts.push(...(await pagedList(c, returnRequestsPath(c.vendorId), [...base, ["cancelType", "CANCEL"]], { extendedTimeout: true, paged: false })));
        for (const status of RETURN_QUERY_STATUSES) {
          receipts.push(...(await pagedList(c, returnRequestsPath(c.vendorId), [...base, ["status", status]], { extendedTimeout: true, paged: false })));
        }
      }
      return mapReturnRequests(receipts);
    },
  };
}
