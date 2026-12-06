import { afterEach, describe, expect, it, vi } from "vitest";
import { CoupangError } from "./errors";
import { MOCK_PRODUCTS, MOCK_VENDOR_API_ERROR, MOCK_VENDOR_AUTH_ERROR } from "./mock";
import { getCoupangProvider } from "./provider";

const creds = { vendorId: "A00000000", accessKey: "ak", secretKey: "sk" };

describe("mock provider", () => {
  const p = getCoupangProvider("mock");

  it("connects with any well-formed credentials", async () => {
    expect(p.mode).toBe("mock");
    await expect(p.testConnection(creds)).resolves.toBeUndefined();
  });

  it("simulates auth and api errors with special vendor ids", async () => {
    await expect(p.testConnection({ ...creds, vendorId: MOCK_VENDOR_AUTH_ERROR })).rejects.toMatchObject({ kind: "auth" });
    await expect(p.listProducts({ ...creds, vendorId: MOCK_VENDOR_API_ERROR })).rejects.toMatchObject({ kind: "api" });
  });

  it("returns test products with unique vendorItemIds and does not share state", async () => {
    const items = await p.listProducts(creds);
    expect(items).toHaveLength(MOCK_PRODUCTS.length);
    expect(new Set(items.map((i) => i.vendorItemId)).size).toBe(items.length);
    expect(items.every((i) => i.productName.startsWith("[테스트]"))).toBe(true);
    items[0].productName = "changed";
    expect((await p.listProducts(creds))[0].productName).not.toBe("changed");
  });
});

describe("live provider", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("stays off unless COUPANG_LIVE_BETA=true (no network call)", async () => {
    vi.stubEnv("COUPANG_LIVE_BETA", "");
    const p = getCoupangProvider("live");
    const err = await p.testConnection(creds).catch((e) => e);
    expect(err).toBeInstanceOf(CoupangError);
    expect(err.kind).toBe("not_available");
    expect(err.message).not.toContain("sk");
  });

  it("is the real client when the beta switch is on", () => {
    vi.stubEnv("COUPANG_LIVE_BETA", "true");
    const p = getCoupangProvider("live");
    expect(p.mode).toBe("live");
    expect(typeof p.listOrderChanges).toBe("function");
  });
});
