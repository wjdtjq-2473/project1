import { describe, expect, it } from "vitest";
import { isGuestOnlyPath, isProtectedPath, safeRedirectPath } from "@/lib/routes";

describe("safeRedirectPath", () => {
  it.each([
    ["/products", "/products"],
    ["/products?q=티셔츠", "/products?q=%ED%8B%B0%EC%85%94%EC%B8%A0"],
    ["/orders#top", "/orders#top"],
  ])("allows internal path %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.com",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "javascript:alert(1)",
    "products",
    "",
    "/ok\n",
    null,
    undefined,
    42,
    "/" + "a".repeat(600),
  ])("rejects %s", (input) => {
    expect(safeRedirectPath(input)).toBe("/dashboard");
  });
});

describe("route groups", () => {
  it("protects app routes including nested paths", () => {
    expect(isProtectedPath("/dashboard")).toBe(true);
    expect(isProtectedPath("/products/123")).toBe(true);
    expect(isProtectedPath("/productsX")).toBe(false);
    expect(isProtectedPath("/")).toBe(false);
    expect(isProtectedPath("/login")).toBe(false);
  });
  it("detects guest-only pages", () => {
    expect(isGuestOnlyPath("/login")).toBe(true);
    expect(isGuestOnlyPath("/reset-password")).toBe(false);
  });
});
