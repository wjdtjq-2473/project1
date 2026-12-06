import { coupangError } from "./errors";
import { createLiveProvider } from "./live";
import { mockCoupangProvider } from "./mock";
import type { CoupangProvider } from "./types";

/**
 * The real provider is built from the official docs but has not been tested
 * against a real seller account yet (Coupang has no test environment). It
 * therefore needs a second, explicit switch: COUPANG_LIVE_BETA=true.
 */
export function isLiveBetaEnabled(): boolean {
  return process.env.COUPANG_LIVE_BETA === "true";
}

const disabledLiveProvider: CoupangProvider = {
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
  async listOrderChanges() {
    throw coupangError("not_available");
  },
};

export function getCoupangProvider(mode: "mock" | "live"): CoupangProvider {
  if (mode !== "live") return mockCoupangProvider;
  return isLiveBetaEnabled() ? createLiveProvider() : disabledLiveProvider;
}
