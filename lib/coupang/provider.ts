import { coupangError } from "./errors";
import { mockCoupangProvider } from "./mock";
import type { CoupangProvider } from "./types";

/**
 * Placeholder for the real Coupang Open API client. It is implemented in
 * PHASE 7, only after the official documentation (endpoints, HMAC signing,
 * parameters, response fields, rate limits, IP allow-listing) is verified.
 */
const liveCoupangProvider: CoupangProvider = {
  mode: "live",
  async testConnection() {
    throw coupangError("not_available");
  },
  async listProducts() {
    throw coupangError("not_available");
  },
  async listOrders() {
    throw coupangError("not_available");
  },
};

export function getCoupangProvider(mode: "mock" | "live"): CoupangProvider {
  return mode === "live" ? liveCoupangProvider : mockCoupangProvider;
}
