import { describe, expect, it, vi } from "vitest";
import { createMockMailer, createResendMailer, emailErrorMessage, type ResendSendFn } from "@/lib/notifications/mailer";
import {
  type AlertItem,
  alertLevelOf,
  buildStockAlertEmail,
  DEFAULT_NOTIFICATION_SETTINGS,
  escapeHtml,
  shouldEmail,
} from "@/lib/notifications/stock-alert";
import { notificationSettingsSchema } from "@/lib/notifications/validation";

const item = (over: Partial<AlertItem> = {}): AlertItem => ({
  level: "stockout",
  name: "기본 반팔 티셔츠",
  optionName: "블랙 / L",
  sku: "TS-1",
  currentStock: 3,
  safetyStock: 5,
  recommendedQty: 40,
  ...over,
});

describe("alertLevelOf", () => {
  it("maps inventory status to alert level", () => {
    expect(alertLevelOf("stockout")).toBe("stockout");
    expect(alertLevelOf("reorder")).toBe("reorder");
    expect(alertLevelOf("caution")).toBe("none");
    expect(alertLevelOf("ok")).toBe("none");
    expect(alertLevelOf("insufficient_data")).toBe("none");
  });
  it("never alerts inactive products", () => {
    expect(alertLevelOf("stockout", false)).toBe("none");
  });
});

describe("shouldEmail", () => {
  const s = DEFAULT_NOTIFICATION_SETTINGS;
  it("follows the per-level switches", () => {
    expect(shouldEmail("stockout", s)).toBe(true);
    expect(shouldEmail("reorder", { ...s, notify_reorder: false })).toBe(false);
    expect(shouldEmail("stockout", { ...s, notify_reorder: false })).toBe(true);
    expect(shouldEmail("stockout", { ...s, notify_stockout: false })).toBe(false);
  });
  it("the main switch turns everything off", () => {
    expect(shouldEmail("stockout", { ...s, email_enabled: false })).toBe(false);
    expect(shouldEmail("reorder", { ...s, email_enabled: false })).toBe(false);
  });
});

describe("buildStockAlertEmail", () => {
  const site = "https://app.example";

  it("one product: subject names it", () => {
    const m = buildStockAlertEmail([item()], site);
    expect(m.subject).toBe("[StockPilot] 재고 부족: 기본 반팔 티셔츠");
    expect(m.text).toContain("[재고 부족] 기본 반팔 티셔츠 (블랙 / L) / SKU TS-1 / 현재 3개 · 안전재고 5개 · 추천 발주 40개");
    expect(m.text).toContain(`${site}/inventory`);
    expect(m.text).toContain(`${site}/settings`);
  });

  it("several products are grouped in one mail, stockout first", () => {
    const m = buildStockAlertEmail(
      [item({ level: "reorder", name: "가방" }), item({ name: "양말" }), item({ level: "reorder", name: "모자" })],
      site,
    );
    expect(m.subject).toBe("[StockPilot] 재고 부족: 양말 외 2개");
    expect(m.text.split("\n")[0]).toBe("재고 알림: 재고 부족 1개, 발주 필요 2개");
    const lines = m.text.split("\n").filter((l) => l.startsWith("- "));
    expect(lines.map((l) => l.slice(0, 12))).toEqual(["- [재고 부족] 양말", "- [발주 필요] 가방", "- [발주 필요] 모자"]);
  });

  it("only reorder items: subject says 발주 필요", () => {
    expect(buildStockAlertEmail([item({ level: "reorder" })], site).subject).toMatch(/^\[StockPilot\] 발주 필요: /);
  });

  it("escapes product names in HTML and keeps the subject on one line", () => {
    const m = buildStockAlertEmail([item({ name: '<img src=x onerror="alert(1)">\r\nBcc: x@y.z', sku: "<b>" })], site);
    expect(m.html).not.toContain("<img");
    expect(m.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(m.html).toContain("SKU &lt;b&gt;");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });

  it("shortens long names in the subject", () => {
    const m = buildStockAlertEmail([item({ name: "가".repeat(50) })], site);
    expect(m.subject).toBe(`[StockPilot] 재고 부족: ${"가".repeat(30)}…`);
  });

  it("no sales data → recommended quantity explained", () => {
    expect(buildStockAlertEmail([item({ recommendedQty: null })], site).text).toContain("추천 발주 판매 데이터 부족");
  });

  it("refuses an empty list", () => {
    expect(() => buildStockAlertEmail([], site)).toThrow();
  });
});

describe("escapeHtml", () => {
  it("escapes the five HTML characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("resend mailer", () => {
  const mail = { from: "S <a@b.c>", to: "me@b.c", subject: "s", html: "<p>h</p>", text: "h", idempotencyKey: "stock-alert/1" };
  const noSleep = async () => {};

  it("sends with the idempotency key and returns the id", async () => {
    const send = vi.fn<ResendSendFn>().mockResolvedValue({ data: { id: "em_1" }, error: null });
    const r = await createResendMailer(send, { sleep: noSleep }).send(mail);
    expect(r).toEqual({ ok: true, providerId: "em_1" });
    expect(send).toHaveBeenCalledWith(
      { from: mail.from, to: ["me@b.c"], subject: "s", html: "<p>h</p>", text: "h" },
      { idempotencyKey: "stock-alert/1" },
    );
  });

  it("retries a rate limit once with the same key", async () => {
    const send = vi
      .fn<ResendSendFn>()
      .mockResolvedValueOnce({ data: null, error: { name: "rate_limit_exceeded", statusCode: 429 } })
      .mockResolvedValueOnce({ data: { id: "em_2" }, error: null });
    const r = await createResendMailer(send, { sleep: noSleep }).send(mail);
    expect(r).toEqual({ ok: true, providerId: "em_2" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][1]).toEqual({ idempotencyKey: "stock-alert/1" });
  });

  it("does not retry quota or validation errors", async () => {
    for (const name of ["daily_quota_exceeded", "validation_error"]) {
      const send = vi.fn<ResendSendFn>().mockResolvedValue({ data: null, error: { name, statusCode: name === "validation_error" ? 403 : 429 } });
      const r = await createResendMailer(send, { sleep: noSleep }).send(mail);
      expect(r).toEqual({ ok: false, errorCode: name });
      expect(send).toHaveBeenCalledTimes(1);
    }
  });

  it("network errors: retried, then reported without details", async () => {
    const send = vi.fn<ResendSendFn>().mockRejectedValue(new Error("connect ECONNREFUSED re_secret_key"));
    const r = await createResendMailer(send, { sleep: noSleep }).send(mail);
    expect(r).toEqual({ ok: false, errorCode: "network_error" });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("unknown error names are not echoed", async () => {
    const send = vi.fn<ResendSendFn>().mockResolvedValue({ data: null, error: { name: "Weird Thing <x>", statusCode: 400 } });
    expect(await createResendMailer(send, { sleep: noSleep }).send(mail)).toEqual({ ok: false, errorCode: "unknown" });
  });

  it("mock mailer never calls anything and reports mock mode", async () => {
    const m = createMockMailer();
    expect(m.mode).toBe("mock");
    expect(await m.send(mail)).toEqual({ ok: true, providerId: "mock-stock-alert/1" });
  });

  it("error messages are Korean and have a fallback", () => {
    expect(emailErrorMessage("daily_quota_exceeded")).toContain("하루 100통");
    expect(emailErrorMessage("validation_error")).toContain("가입 이메일로만");
    expect(emailErrorMessage(null)).toContain("보내지 못했습니다");
  });
});

describe("notificationSettingsSchema", () => {
  it("checkboxes: 'on' is true, missing is false", () => {
    expect(notificationSettingsSchema.parse({ emailEnabled: "on", notifyStockout: "on", notifySpike: "on" })).toEqual({
      emailEnabled: true,
      notifyStockout: true,
      notifyReorder: false,
      notifySpike: true,
      recipientEmail: "",
    });
  });
  it("recipient: trimmed and lower-cased, invalid rejected", () => {
    expect(notificationSettingsSchema.parse({ recipientEmail: " Me@Shop.KR " }).recipientEmail).toBe("me@shop.kr");
    const bad = notificationSettingsSchema.safeParse({ recipientEmail: "not-an-email" });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0].path).toEqual(["recipientEmail"]);
  });
});
