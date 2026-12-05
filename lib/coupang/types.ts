/**
 * StockPilot's INTERNAL shapes for Coupang data.
 *
 * These are not Coupang API response formats. The live provider (PHASE 7)
 * will map the official responses into these shapes once the official
 * documentation has been checked. Mock data is written in these shapes too.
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

export interface CoupangProvider {
  readonly mode: "mock" | "live";
  /** Resolves when the credentials work; throws a CoupangError otherwise. */
  testConnection(credentials: CoupangCredentials): Promise<void>;
  /** All options currently registered for the seller. */
  listProducts(credentials: CoupangCredentials): Promise<ProviderProductItem[]>;
}
