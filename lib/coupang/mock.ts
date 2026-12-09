import { coupangError } from "./errors";
import { generateMockOrders } from "./mock-orders";
import type { CoupangCredentials, CoupangProvider, ProviderProductItem } from "./types";

/**
 * Mock provider: never contacts Coupang. Returns fixed test data so the rest
 * of the app can be built and tested before the real API is connected.
 *
 * To try the error states, use these Vendor IDs:
 *   MOCK-AUTH-ERROR → authentication error
 *   MOCK-API-ERROR  → API (server) error
 *   MOCK-SPIKE      → normal data, but one option's sales jump in the last
 *                     3 days (to try the sales spike alert)
 */
export const MOCK_VENDOR_AUTH_ERROR = "MOCK-AUTH-ERROR";
export const MOCK_VENDOR_API_ERROR = "MOCK-API-ERROR";

export const MOCK_PRODUCTS: readonly ProviderProductItem[] = [
  { sellerProductId: "MOCK-SP-100", vendorItemId: "MOCK-VI-1001", productName: "[테스트] 기본 반팔 티셔츠", optionName: "블랙 / M" },
  { sellerProductId: "MOCK-SP-100", vendorItemId: "MOCK-VI-1002", productName: "[테스트] 기본 반팔 티셔츠", optionName: "블랙 / L" },
  { sellerProductId: "MOCK-SP-100", vendorItemId: "MOCK-VI-1003", productName: "[테스트] 기본 반팔 티셔츠", optionName: "화이트 / M" },
  { sellerProductId: "MOCK-SP-200", vendorItemId: "MOCK-VI-2001", productName: "[테스트] 스테인리스 텀블러 500ml", optionName: "실버" },
  { sellerProductId: "MOCK-SP-200", vendorItemId: "MOCK-VI-2002", productName: "[테스트] 스테인리스 텀블러 500ml", optionName: "네이비" },
  { sellerProductId: "MOCK-SP-300", vendorItemId: "MOCK-VI-3001", productName: "[테스트] 무선 충전 패드", optionName: null },
];

function check(credentials: CoupangCredentials) {
  if (credentials.vendorId === MOCK_VENDOR_AUTH_ERROR) throw coupangError("auth");
  if (credentials.vendorId === MOCK_VENDOR_API_ERROR) throw coupangError("api");
}

export const mockCoupangProvider: CoupangProvider = {
  mode: "mock",
  async testConnection(credentials) {
    check(credentials);
  },
  async listProducts(credentials) {
    check(credentials);
    return MOCK_PRODUCTS.map((p) => ({ ...p }));
  },
  async listOrders(credentials, range) {
    check(credentials);
    return generateMockOrders(credentials.vendorId, range);
  },
  async listOrderChanges(credentials) {
    check(credentials);
    return []; // Mock orders already carry their cancel/return state.
  },
};
