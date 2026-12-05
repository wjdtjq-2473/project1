import { describe, expect, it } from "vitest";
import { authErrorMessage, GENERIC_AUTH_ERROR } from "@/lib/auth/errors";
import { loginSchema, profileSchema, resetPasswordSchema, signupSchema, toFieldErrors } from "@/lib/auth/validation";

const validSignup = {
  email: "  Seller@Example.com ",
  password: "abcd1234",
  passwordConfirm: "abcd1234",
  businessName: " 스톡상점 ",
  agreeTerms: "on",
};

describe("signupSchema", () => {
  it("accepts valid input and normalizes it", () => {
    const r = signupSchema.parse(validSignup);
    expect(r.email).toBe("seller@example.com");
    expect(r.businessName).toBe("스톡상점");
  });

  it("treats an empty business name as missing", () => {
    expect(signupSchema.parse({ ...validSignup, businessName: "  " }).businessName).toBeUndefined();
  });

  it.each([
    [{ email: "not-an-email" }, "email"],
    [{ password: "short1", passwordConfirm: "short1" }, "password"],
    [{ password: "abcdefgh", passwordConfirm: "abcdefgh" }, "password"],
    [{ password: "12345678", passwordConfirm: "12345678" }, "password"],
    [{ passwordConfirm: "different1" }, "passwordConfirm"],
    [{ agreeTerms: undefined }, "agreeTerms"],
    [{ businessName: "가".repeat(101) }, "businessName"],
  ])("rejects %o (field: %s)", (patch, field) => {
    const r = signupSchema.safeParse({ ...validSignup, ...patch });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(toFieldErrors(r.error))).toContain(field);
  });

  it("reports a password mismatch together with other errors", () => {
    const r = signupSchema.safeParse({ ...validSignup, email: "bad", passwordConfirm: "other123" });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(toFieldErrors(r.error))).toEqual(expect.arrayContaining(["email", "passwordConfirm"]));
  });

  it("returns Korean messages", () => {
    const r = signupSchema.safeParse({ ...validSignup, email: "x" });
    expect(r.success).toBe(false);
    if (!r.success) expect(toFieldErrors(r.error).email).toBe("올바른 이메일 형식이 아닙니다.");
  });
});

describe("other schemas", () => {
  it("login requires both fields", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
  });
  it("reset password requires matching strong password", () => {
    expect(resetPasswordSchema.safeParse({ password: "abcd1234", passwordConfirm: "abcd1234" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ password: "abcd1234", passwordConfirm: "abcd12345" }).success).toBe(false);
  });
  it("profile limits lengths", () => {
    expect(profileSchema.safeParse({ businessName: "가".repeat(100), contactName: "" }).success).toBe(true);
    expect(profileSchema.safeParse({ businessName: "", contactName: "가".repeat(51) }).success).toBe(false);
  });
});

describe("authErrorMessage", () => {
  it("maps known codes to Korean", () => {
    expect(authErrorMessage({ code: "invalid_credentials" })).toBe("이메일 또는 비밀번호가 올바르지 않습니다.");
  });
  it("maps 429 to rate limit message", () => {
    expect(authErrorMessage({ status: 429 })).toContain("잠시 후");
  });
  it("never leaks unknown error details", () => {
    expect(authErrorMessage({ code: "some_internal_thing" })).toBe(GENERIC_AUTH_ERROR);
    expect(authErrorMessage(null)).toBe(GENERIC_AUTH_ERROR);
  });
});
