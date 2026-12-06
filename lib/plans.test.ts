import { describe, expect, it } from "vitest";
import { formatProductLimit, isAtProductLimit } from "./plans";

describe("plan limits", () => {
  it("treats null as unlimited", () => {
    expect(isAtProductLimit(null, 1_000_000)).toBe(false);
    expect(formatProductLimit(null)).toBe("무제한");
  });
  it("blocks at the limit", () => {
    expect(isAtProductLimit(50, 49)).toBe(false);
    expect(isAtProductLimit(50, 50)).toBe(true);
    expect(formatProductLimit(50)).toBe("50개");
  });
});
