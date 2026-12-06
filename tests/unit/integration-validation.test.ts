import { describe, expect, it } from "vitest";
import { connectionSchema } from "@/lib/integrations/validation";

describe("connectionSchema", () => {
  it("accepts all three values and trims them", () => {
    const r = connectionSchema.parse({ vendorId: " A001 ", accessKey: " ak ", secretKey: "sk" });
    expect(r).toEqual({ vendorId: "A001", accessKey: "ak", secretKey: "sk", keyExpiresAt: "" });
  });

  it("allows both keys blank (keep saved keys)", () => {
    expect(connectionSchema.safeParse({ vendorId: "A001", accessKey: "", secretKey: "" }).success).toBe(true);
  });

  it("rejects only one key", () => {
    const r = connectionSchema.safeParse({ vendorId: "A001", accessKey: "ak", secretKey: "" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["secretKey"]);
  });

  it("requires vendor id and rejects spaces, Korean and over-long values", () => {
    expect(connectionSchema.safeParse({ vendorId: "", accessKey: "", secretKey: "" }).success).toBe(false);
    expect(connectionSchema.safeParse({ vendorId: "A 1", accessKey: "", secretKey: "" }).success).toBe(false);
    expect(connectionSchema.safeParse({ vendorId: "A1", accessKey: "키", secretKey: "x" }).success).toBe(false);
    expect(connectionSchema.safeParse({ vendorId: "A".repeat(51), accessKey: "", secretKey: "" }).success).toBe(false);
  });
});
