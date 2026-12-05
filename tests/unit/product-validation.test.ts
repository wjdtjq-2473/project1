import { describe, expect, it } from "vitest";
import { toFieldErrors } from "@/lib/auth/validation";
import {
  createProductSchema,
  productListQuerySchema,
  sanitizeSearch,
  stockAdjustSchema,
  updateProductSchema,
} from "@/lib/products/validation";

const valid = {
  name: " 오버핏 티셔츠 ",
  sku: "TS-BLK-M",
  optionName: "블랙 / M",
  initialStock: "50",
  safetyStock: "10",
  leadTimeDays: "7",
  unitCost: "8,500",
  status: "active",
};

const errorsOf = (schema: typeof createProductSchema | typeof stockAdjustSchema, input: unknown) => {
  const r = schema.safeParse(input);
  return r.success ? {} : toFieldErrors(r.error);
};

describe("createProductSchema", () => {
  it("parses and normalizes valid input", () => {
    const r = createProductSchema.parse(valid);
    expect(r).toMatchObject({ name: "오버핏 티셔츠", sku: "TS-BLK-M", initialStock: 50, safetyStock: 10, leadTimeDays: 7, unitCost: 8500 });
  });

  it("allows an empty unit cost and option name", () => {
    const r = createProductSchema.parse({ ...valid, unitCost: "", optionName: "" });
    expect(r.unitCost).toBeNull();
    expect(r.optionName).toBe("");
  });

  it.each([
    [{ name: "  " }, "name"],
    [{ sku: "" }, "sku"],
    [{ sku: "TS BLK" }, "sku"],
    [{ initialStock: "-1" }, "initialStock"],
    [{ initialStock: "1.5" }, "initialStock"],
    [{ initialStock: "abc" }, "initialStock"],
    [{ safetyStock: "" }, "safetyStock"],
    [{ leadTimeDays: "366" }, "leadTimeDays"],
    [{ unitCost: "-100" }, "unitCost"],
    [{ unitCost: "1.234" }, "unitCost"],
    [{ status: "deleted" }, "status"],
    [{ name: "a".repeat(201) }, "name"],
    [{ name: "bad\u0007name" }, "name"],
  ])("rejects %o", (patch, field) => {
    expect(Object.keys(errorsOf(createProductSchema, { ...valid, ...patch }))).toContain(field);
  });

  it("update schema ignores initial stock (stock changes go through the ledger)", () => {
    const r = updateProductSchema.parse({ ...valid, initialStock: "999" });
    expect("initialStock" in r).toBe(false);
  });
});

describe("stockAdjustSchema", () => {
  const key = "7b0a3c3e-9f55-4a43-9a3e-9b6b4c1f2a10";
  it("accepts signed deltas and absolute targets", () => {
    expect(stockAdjustSchema.parse({ mode: "delta", quantity: "+10", note: "", eventKey: key }).quantity).toBe(10);
    expect(stockAdjustSchema.parse({ mode: "delta", quantity: "-2", note: "파손", eventKey: key }).quantity).toBe(-2);
    expect(stockAdjustSchema.parse({ mode: "set", quantity: "0", note: "", eventKey: key }).quantity).toBe(0);
  });
  it.each([
    [{ mode: "delta", quantity: "0" }, "quantity"],
    [{ mode: "set", quantity: "-1" }, "quantity"],
    [{ mode: "delta", quantity: "1.5" }, "quantity"],
    [{ mode: "delta", quantity: "99999999" }, "quantity"],
    [{ mode: "other", quantity: "1" }, "mode"],
    [{ mode: "delta", quantity: "1", eventKey: "not-a-uuid" }, "eventKey"],
  ])("rejects %o", (patch, field) => {
    expect(Object.keys(errorsOf(stockAdjustSchema, { note: "", eventKey: key, ...patch }))).toContain(field);
  });
});

describe("search and list query", () => {
  it("strips PostgREST filter syntax from search terms", () => {
    expect(sanitizeSearch("a,b.or(id.eq.1)*%")).toBe("a b or id eq 1");
    expect(sanitizeSearch("  티셔츠   블랙 ")).toBe("티셔츠 블랙");
    expect(sanitizeSearch("x".repeat(80))).toHaveLength(50);
  });
  it("falls back to defaults for invalid URL params", () => {
    expect(productListQuerySchema.parse({ status: "hack", stock: "??", page: "-4" })).toEqual({
      q: "",
      status: "all",
      stock: "all",
      page: 1,
    });
    expect(productListQuerySchema.parse({ q: "셔츠", status: "active", stock: "low", page: "3" })).toEqual({
      q: "셔츠",
      status: "active",
      stock: "low",
      page: 3,
    });
  });
});
