/**
 * StockPilot's INTERNAL shapes for Coupang data.
 *
 * These are not Coupang API response formats. The live provider
 * (lib/coupang/live.ts) maps the official responses into these shapes,
 * following docs/COUPANG_API_NOTES.md. Mock data uses these shapes too.
 */

export type CoupangCredentials = {
  vendorId: string;
  accessKey: string;
  secretKey: string;
};

/** One sellable option on Coupang. vendorItemId is the link key. */
export type ProviderProductItem = {
  sellerProductId: string | null;
  vendorItemId: string;
  productName: string;
  optionName: string | null;
};

/** StockPilot's normalized order line status (mapping from Coupang in PHASE 7). */
export type OrderLineStatus =
  | "paid"
  | "preparing"
  | "shipping"
  | "delivered"
  | "canceled"
  | "return_requested"
  | "returned";

export type ProviderOrderLine = {
  /** Stable id of the line within its order. */
  lineId: string;
  vendorItemId: string;
  quantity: number;
  /**
   * Units of this line whose cancellation is confirmed (0..quantity).
   * A partial cancel keeps the line's status; a full cancel is status "canceled".
   */
  canceledQuantity: number;
  status: OrderLineStatus;
  /** Provider's own status text, kept for reference only. */
  rawStatus: string | null;
};

/** No buyer personal data (name, address, phone) is ever part of this type. */
export type ProviderOrder = {
  orderId: string;
  orderedAt: string; // ISO 8601
  rawStatus: string | null;
  lines: ProviderOrderLine[];
};

export type OrderRange = { from: Date; to: Date };

/**
 * A change reported separately from the order list (Coupang lists cancels
 * and returns in their own API). Applied only to lines already stored.
 * `count` is the total confirmed units for that order + option.
 */
export type ProviderLineChange = {
  orderId: string;
  vendorItemId: string;
  kind: "cancel" | "return_requested" | "returned";
  count: number;
};

export interface CoupangProvider {
  readonly mode: "mock" | "live";
  /** Resolves when the credentials work; throws a CoupangError otherwise. */
  testConnection(credentials: CoupangCredentials): Promise<void>;
  /** All options currently registered for the seller. */
  listProducts(credentials: CoupangCredentials): Promise<ProviderProductItem[]>;
  /** Orders placed within the range (inclusive from, exclusive to). */
  listOrders(credentials: CoupangCredentials, range: OrderRange): Promise<ProviderOrder[]>;
  /** Cancels and returns received within the range (empty for providers that put them in listOrders). */
  listOrderChanges(credentials: CoupangCredentials, range: OrderRange): Promise<ProviderLineChange[]>;
}
