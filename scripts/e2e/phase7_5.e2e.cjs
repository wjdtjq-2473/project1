// Dev/test only. End-to-end check of PHASE 7.5 (low-stock e-mail alerts)
// against a running app (BASE_URL, EMAIL_MODE unset = test mode) backed by scripts/local-stack.
//   node scripts/e2e/phase7_5.e2e.cjs [screenshotDir]
const { chromium } = require("playwright");
const { Client } = require("pg");
const assert = require("node:assert/strict");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

/** PHASE 8-3: a successful connect now syncs and may jump to /integrations/bulk. */
async function afterConnect(p) {
  for (let i = 0; i < 120; i++) {
    if (p.url().includes("/integrations/bulk")) break;
    if ((await p.locator("text=쿠팡 연결에 성공했습니다.").count().catch(() => 0)) > 0) break;
    await p.waitForTimeout(500);
  }
  if (p.url().includes("/integrations/bulk")) await p.goto(`${BASE}/integrations`);
  await p.waitForSelector("main >> text=연결 성공");
}

const DB_URL = process.env.E2E_DB_URL ?? "postgres://postgres@127.0.0.1:54329/sp_e2e";
const SHOTS = process.argv[2];
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

(async () => {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  const email = `seller-p75-${stamp}@example.com`;
  await a.goto(`${BASE}/signup`);
  await a.fill("input[name=email]", email);
  await a.fill("input[name=businessName]", "알림상점");
  await a.fill("input[name=password]", "abcd1234");
  await a.fill("input[name=passwordConfirm]", "abcd1234");
  await a.check("input[name=agreeTerms]");
  await a.click("button[type=submit]");
  await a.waitForURL(/\/dashboard/);
  const { rows: [{ id: userId }] } = await db.query(`select id from auth.users where email = $1`, [email]);
  const logs = async () =>
    (await db.query(`select kind, mode, status, to_email, subject, body_text from public.email_logs where user_id = $1 order by created_at`, [userId])).rows;

  // 1. Settings: test mode is clearly shown; defaults are on.
  await a.goto(`${BASE}/settings`);
  await a.waitForSelector("text=테스트 모드 — 실제로 발송되지 않음.");
  assert.equal(await a.isChecked("input[name=emailEnabled]"), true);
  assert.equal(await a.isChecked("input[name=notifyStockout]"), true);
  assert.equal(await a.isChecked("input[name=notifyReorder]"), true);
  await a.waitForSelector("text=아직 보낸 메일이 없습니다.");
  ok("settings show the test-mode notice; alerts are on by default");

  // 2. Invalid recipient rejected; valid one saved.
  await a.fill("input[name=recipientEmail]", "not-an-email");
  await a.click("main form:has(input[name=recipientEmail]) button[type=submit]");
  await a.waitForSelector("text=올바른 이메일 형식이 아닙니다.");
  await a.fill("input[name=recipientEmail]", "Alerts@Shop.example");
  await a.click("main form:has(input[name=recipientEmail]) button[type=submit]");
  await a.waitForSelector("text=알림 설정을 저장했습니다.");
  await a.goto(`${BASE}/settings`);
  assert.equal(await a.inputValue("input[name=recipientEmail]"), "alerts@shop.example");
  ok("recipient e-mail validated and saved (lower-cased)");

  // 3. Test e-mail goes to the outbox, not out.
  await a.click("main button:has-text('테스트 메일 보내기')");
  await a.waitForSelector("text=테스트 모드라 실제로 보내지 않고");
  await a.waitForSelector("main li:has-text('[StockPilot] 테스트 메일') >> text=테스트 · 발송 안 됨");
  assert.deepEqual((await logs()).map((l) => [l.kind, l.mode, l.status, l.to_email]), [["test", "mock", "sent", "alerts@shop.example"]]);
  ok("test e-mail is stored in the test outbox (mode mock, nothing sent)");

  // 4. Product with stock 10, safety 5 (no sales data → no alert), then drop to 3 → 재고 부족 alert.
  const productName = '알림 <b>티셔츠</b>';
  await a.goto(`${BASE}/products/new`);
  await a.fill("input[name=name]", productName);
  await a.fill("input[name=sku]", "AL-1");
  await a.fill("input[name=initialStock]", "10");
  await a.fill("input[name=safetyStock]", "5");
  await a.fill("input[name=leadTimeDays]", "7");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품을 등록했습니다.");
  const productUrl = a.url().split("?")[0];
  assert.equal((await logs()).length, 1);
  ok("new product above safety stock: no alert");

  const adjust = async (delta, expectStock) => {
    await a.goto(productUrl);
    await a.fill("input[name=quantity]", String(delta));
    await a.click("main form:has(input[name=quantity]) button[type=submit]");
    await a.waitForFunction((n) => new RegExp(`현재 재고\\s*${n}\\s*개`).test(document.body.innerText), expectStock);
  };
  await adjust(-7, 3);
  let l = await logs();
  assert.equal(l.length, 2);
  assert.equal(l[1].kind, "stock_alert");
  assert.equal(l[1].subject, `[StockPilot] 재고 부족: ${productName}`);
  assert.match(l[1].body_text, /\[재고 부족\] 알림 <b>티셔츠<\/b> \/ SKU AL-1 \/ 현재 3개 · 안전재고 5개/);
  ok("stock 10 → 3 (safety 5): one '재고 부족' alert mail");

  // 5. Dropping further does not alert again.
  await adjust(-1, 2);
  assert.equal((await logs()).length, 2);
  ok("stock 3 → 2: still 재고 부족, no second mail");

  // 6. Refill resets; next drop alerts again.
  await adjust(20, 22);
  assert.equal((await logs()).length, 2);
  await adjust(-20, 2);
  l = await logs();
  assert.equal(l.length, 3);
  assert.equal(l[2].kind, "stock_alert");
  ok("refill to 22 resets; dropping to 2 again sends a new alert");

  // 7. Outbox shows the alert as text (product name not rendered as HTML).
  await a.goto(`${BASE}/settings`);
  const item = a.locator(`main li:has-text("${productName}")`).first();
  await item.locator("summary").click();
  const pre = await item.locator("pre").innerText();
  assert.match(pre, /알림 <b>티셔츠<\/b>/);
  assert.equal(await a.locator("main li b:has-text('티셔츠')").count(), 0);
  await shot(a, "p75-settings-outbox");
  ok("outbox lists the alert; the product name is shown as text, not HTML");

  // 8. Main switch off: state still tracked, no mail.
  await a.uncheck("input[name=emailEnabled]");
  await a.click("main form:has(input[name=recipientEmail]) button[type=submit]");
  await a.waitForSelector("text=알림 설정을 저장했습니다.");
  await adjust(20, 22);
  await adjust(-20, 2);
  assert.equal((await logs()).length, 3);
  const { rows: [st] } = await db.query(`select level from public.stock_alert_state where user_id = $1`, [userId]);
  assert.equal(st.level, "stockout");
  ok("alerts turned off: no mail, but the level is still tracked (no backlog later)");

  // 9. Order sync path: a linked product near safety stock gets an alert after orders are applied.
  await a.goto(`${BASE}/settings`);
  await a.check("input[name=emailEnabled]");
  await a.click("main form:has(input[name=recipientEmail]) button[type=submit]");
  await a.waitForSelector("text=알림 설정을 저장했습니다.");
  await a.goto(`${BASE}/products/new`);
  await a.fill("input[name=name]", "동기화 알림 상품");
  await a.fill("input[name=sku]", "AL-SYNC");
  await a.fill("input[name=initialStock]", "6");
  await a.fill("input[name=safetyStock]", "5");
  await a.fill("input[name=leadTimeDays]", "7");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품을 등록했습니다.");
  await db.query(`update public.products set tracking_started_at = now() - interval '20 days' where user_id = $1 and sku = 'AL-SYNC'`, [userId]);
  await a.goto(`${BASE}/integrations`);
  await a.fill("input[name=vendorId]", "A00075000");
  await a.fill("input[name=accessKey]", "ak-e2e");
  await a.fill("input[name=secretKey]", "sk-e2e");
  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await afterConnect(a);
  await a.click("main button:has-text('1. 상품 불러오기')");
  await a.waitForSelector("text=쿠팡 옵션 6개를 불러왔습니다.");
  await a.goto(`${BASE}/integrations?link=unlinked`);
  // 8-3: orders were already pulled in at connect, so linking applies them;
  // count from before the link (one alert in total, from the link or the sync).
  const before = (await logs()).length;
  await a.click("main tr:has-text('MOCK-VI-1001') >> text=연결하기");
  await a.waitForURL(/\/integrations\/items\//);
  await a.click("main li:has-text('AL-SYNC') button:has-text('이 상품과 연결')");
  await a.waitForSelector("text=쿠팡 옵션을 내 상품과 연결했습니다.");
  await a.click("main button:has-text('2. 주문 불러오기')");
  await a.waitForSelector("text=건을 반영했습니다");
  const { rows: [sp] } = await db.query(`select current_stock from public.products where user_id = $1 and sku = 'AL-SYNC'`, [userId]);
  assert.ok(sp.current_stock <= 5, `expected stock at or below safety, got ${sp.current_stock}`);
  l = await logs();
  assert.equal(l.length, before + 1);
  assert.equal(l.at(-1).kind, "stock_alert");
  assert.match(l.at(-1).body_text, /\[재고 부족\] 동기화 알림 상품/);
  ok(`linked orders dropped stock 6 → ${sp.current_stock}: exactly one 재고 부족 alert (link + order sync)`);

  // 10. Another user cannot see these logs (RLS through the app).
  const b = await (await browser.newContext()).newPage();
  await b.goto(`${BASE}/signup`);
  await b.fill("input[name=email]", `seller-p75b-${stamp}@example.com`);
  await b.fill("input[name=password]", "abcd1234");
  await b.fill("input[name=passwordConfirm]", "abcd1234");
  await b.check("input[name=agreeTerms]");
  await b.click("button[type=submit]");
  await b.waitForURL(/\/dashboard/);
  await b.goto(`${BASE}/settings`);
  await b.waitForSelector("text=아직 보낸 메일이 없습니다.");
  ok("another seller's outbox is empty (cannot see the first seller's mails)");

  assert.deepEqual(errors, [], `console errors: ${errors.join(" | ")}`);
  ok("no browser console errors");
  await browser.close();
  await db.end();
  console.log(`\nALL ${step} CHECKS PASSED`);
})().catch((err) => {
  console.error("E2E FAILED:", err.message);
  process.exit(1);
});
