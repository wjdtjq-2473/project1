// Dev/test only. End-to-end check of order sync → stock (PHASE 5) against a
// running app (BASE_URL) backed by scripts/local-stack, in COUPANG_MODE=mock.
// Uses psql access to the local stack DB (E2E_DB_URL) to simulate a product
// registered 10 days ago and a returned order.
// Usage: node scripts/e2e/phase5.e2e.cjs [screenshotDir]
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

async function signup(page, email, business) {
  await page.goto(`${BASE}/signup`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=businessName]", business);
  await page.fill("input[name=password]", "abcd1234");
  await page.fill("input[name=passwordConfirm]", "abcd1234");
  await page.check("input[name=agreeTerms]");
  await page.click("button[type=submit]");
  await page.waitForURL(/\/dashboard/);
}

(async () => {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  const email = `seller-p5-${stamp}@example.com`;
  await signup(a, email, "오더상점");
  const { rows: [{ id: userId }] } = await db.query(`select id from auth.users where email = $1`, [email]);

  // Product registered "10 days ago" with 50 counted.
  await a.goto(`${BASE}/products/new`);
  await a.fill("input[name=name]", "기본 반팔 티셔츠");
  await a.fill("input[name=sku]", "TS-BLK-M");
  await a.fill("input[name=optionName]", "블랙 / M");
  await a.fill("input[name=initialStock]", "50");
  await a.fill("input[name=safetyStock]", "5");
  await a.fill("input[name=leadTimeDays]", "7");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품을 등록했습니다.");
  const productUrl = a.url();
  await db.query(`update public.products set tracking_started_at = now() - interval '10 days' where user_id = $1`, [userId]);
  ok("product registered (tracking start set to 10 days ago)");

  await a.goto(`${BASE}/orders`);
  await a.waitForSelector("text=표시할 주문이 없습니다");
  await a.waitForSelector("main >> text=쿠팡 연결하기");
  ok("orders page: empty state and connect prompt before connecting");

  await a.goto(`${BASE}/integrations`);
  await a.fill("input[name=vendorId]", "A00055555");
  await a.fill("input[name=accessKey]", "ak");
  await a.fill("input[name=secretKey]", "sk");
  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await afterConnect(a);
  await a.click("main button:has-text('1. 상품 불러오기')");
  await a.waitForSelector("text=쿠팡 옵션 6개를 불러왔습니다.");
  await a.goto(`${BASE}/integrations?link=unlinked`);
  await a.click("main tr:has-text('MOCK-VI-1001') >> text=연결하기");
  await a.waitForURL(/\/integrations\/items\//);
  await a.click("main li:has-text('TS-BLK-M') button:has-text('이 상품과 연결')");
  await a.waitForSelector("text=쿠팡 옵션을 내 상품과 연결했습니다.");
  ok("connected, synced options, linked MOCK-VI-1001 → TS-BLK-M");

  await a.click("main button:has-text('2. 주문 불러오기')");
  await a.waitForSelector("text=/주문 \\d+건을 불러왔고, 재고 변동 \\d+건을 반영했습니다/");
  const msg = await a.locator("main [role=status]:has-text('주문')").last().innerText();
  ok(`order sync: ${msg.split("\n")[0]}`);

  // Expected stock from the stored lines: only tracked, non-canceled lines deduct.
  const { rows: [exp] } = await db.query(
    `select coalesce(sum(oi.quantity - oi.canceled_quantity) filter (where oi.status <> 'canceled' and oi.ordered_at >= p.tracking_started_at), 0)::int as deducted,
            count(*) filter (where oi.ordered_at < p.tracking_started_at)::int as before_tracking,
            count(*)::int as lines
       from public.order_items oi join public.products p on p.id = oi.product_id
      where oi.user_id = $1`,
    [userId],
  );
  const { rows: [{ current_stock: stockAfter }] } = await db.query(`select current_stock from public.products where user_id = $1`, [userId]);
  assert.ok(exp.lines > 0, "linked option has orders");
  assert.ok(exp.deducted > 0, "some orders after registration");
  assert.ok(exp.before_tracking > 0, "some orders before registration");
  assert.equal(stockAfter, 50 - exp.deducted);
  ok(`stock 50 → ${stockAfter}: only ${exp.deducted} units from orders after registration; ${exp.before_tracking} earlier lines ignored`);

  const { rows: [{ unlinked_applied }] } = await db.query(
    `select count(*)::int as unlinked_applied from public.order_items where user_id = $1 and product_id is null and sale_applied`,
    [userId],
  );
  assert.equal(unlinked_applied, 0);
  ok("lines of unlinked options are stored but never applied");

  await a.click("main button:has-text('2. 주문 불러오기')");
  await a.waitForSelector("text=재고 변동 0건을 반영했습니다");
  const { rows: [{ current_stock: stockAgain }] } = await db.query(`select current_stock from public.products where user_id = $1`, [userId]);
  assert.equal(stockAgain, stockAfter);
  ok("re-sync is idempotent: 0 new stock changes, stock unchanged");

  await a.goto(`${BASE}/orders`);
  await a.waitForSelector("main tbody tr");
  assert.ok((await a.locator("main tbody >> text=테스트 데이터").count()) > 0);
  assert.ok((await a.locator("main tbody >> text=/^-\\d+ 차감$/").count()) > 0);
  assert.ok((await a.locator("main tbody >> text=미연결 (미반영)").count()) > 0);
  // Oldest lines (before registration) are on the last page.
  const { rows: [{ n }] } = await db.query(
    `select count(*)::int as n from public.order_items where user_id = $1 and ordered_at >= now() - interval '30 days'`,
    [userId],
  );
  let foundBefore = false;
  for (let pg = Math.ceil(n / 30); pg >= 1 && !foundBefore; pg--) {
    await a.goto(`${BASE}/orders?page=${pg}`);
    await a.waitForSelector("main tbody tr");
    foundBefore = (await a.locator("main tbody >> text=등록 전 주문 (미반영)").count()) > 0;
  }
  assert.ok(foundBefore, "a pre-registration line is labelled");
  await a.goto(`${BASE}/orders`);
  await a.waitForSelector("main tbody tr");
  await shot(a, "p5-01-orders");
  ok("orders page shows test-data label and per-line stock effect");

  await a.click("main >> text=미연결 옵션만");
  await a.waitForURL(/link=unlinked/);
  assert.equal(await a.locator("main tbody >> text=/차감$/").count(), 0);
  ok("unlinked filter shows only unapplied lines");

  // Simulate the provider reporting a return for one deducted line.
  const { rows: [line] } = await db.query(
    `update public.order_items set status = 'returned'
      where id = (select id from public.order_items where user_id = $1 and sale_applied and status <> 'canceled' order by ordered_at desc limit 1)
      returning id, quantity - canceled_quantity as quantity`,
    [userId],
  );
  await a.goto(`${BASE}/orders?status=return`);
  const row = a.locator(`main tbody tr[data-line-id="${line.id}"]`);
  await row.locator("button:has-text('재입고 확인')").click();
  await row.locator("form button:has-text('재입고 확인')").click();
  await a.waitForSelector(`text=재입고했습니다. 현재 재고 ${stockAfter + line.quantity}개`);
  ok(`return restock after confirmation: +${line.quantity}`);
  await a.reload();
  await a.waitForSelector(`main tr[data-line-id="${line.id}"] >> text=재입고 완료`);
  assert.equal(await a.locator(`main tr[data-line-id="${line.id}"] button:has-text('재입고 확인')`).count(), 0);
  assert.equal(await a.locator(`main tr[data-line-id="${line.id}"] button:has-text('재입고 완료')`).isDisabled(), true);
  ok("restock cannot be repeated (button gone, status 재입고 완료)");

  await a.goto(`${BASE}/inventory`);
  await a.waitForSelector("main table");
  const invRow = (await a.locator("main tr:has-text('TS-BLK-M')").innerText()).replace(/\s+/g, " ");
  assert.doesNotMatch(invRow, /데이터 부족/);
  assert.match(invRow, /\d+개/);
  await shot(a, "p5-02-inventory");
  ok(`inventory forecast: ${invRow}`);

  await a.goto(productUrl);
  await a.waitForSelector("text=판매 예측");
  await a.waitForSelector("text=발주점");
  ok("product detail shows sales forecast");

  await a.goto(`${BASE}/dashboard`);
  await a.waitForSelector("main [role=img][aria-label*='판매량']");
  const bar = a.locator("main [role=img] button").last();
  await bar.hover();
  await a.waitForSelector("main [role=img] [role=status]");
  const card = (await a.locator("main div:has(> p:text('발주 필요'))").first().innerText()).replace(/\s+/g, " ");
  assert.doesNotMatch(card, /발주 필요 -/);
  await shot(a, "p5-03-dashboard");
  ok("dashboard: 30-day sales chart with hover tooltip; 발주 필요 computed");

  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await signup(b, `seller-p5b-${stamp}@example.com`, "비상점");
  await b.goto(`${BASE}/orders`);
  await b.waitForSelector("text=표시할 주문이 없습니다");
  await b.goto(`${BASE}/orders?days=90`);
  await b.waitForSelector("text=표시할 주문이 없습니다");
  ok("another seller sees none of these orders");

  assert.deepEqual(errors, []);
  ok("no browser console errors");
  await browser.close();
  await db.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
