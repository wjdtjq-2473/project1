// Dev/test only. End-to-end check of auth + product management against a
// running app (BASE_URL) backed by scripts/local-stack. Requires Playwright.
// Usage: node scripts/e2e/phase3.e2e.cjs [screenshotDir]
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { Client } = require("pg");

const DB_URL = process.env.E2E_DB_URL ?? "postgres://postgres@127.0.0.1:54329/sp_e2e";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.argv[2];
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);

async function signup(page, email, business) {
  await page.goto(`${BASE}/signup`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=businessName]", business);
  await page.fill("input[name=password]", "abcd1234");
  await page.fill("input[name=passwordConfirm]", "abcd1234");
  await page.check("input[name=agreeTerms]");
  await page.click("button[type=submit]");
  // PHASE 8-2: sign-up continues on the card page (mock test card, no charge).
  await page.waitForURL(`${BASE}/setup/card`);
  await page.click("button[type=submit]:has-text('무료 체험 시작')");
  await page.waitForURL(/\/dashboard/);
}

async function createProduct(page, { name, sku, option = "", stock = "0", safety = "0", lead = "7", cost = "" }) {
  await page.goto(`${BASE}/products/new`);
  await page.fill("input[name=name]", name);
  await page.fill("input[name=sku]", sku);
  await page.fill("input[name=optionName]", option);
  await page.fill("input[name=initialStock]", stock);
  await page.fill("input[name=safetyStock]", safety);
  await page.fill("input[name=leadTimeDays]", lead);
  await page.fill("input[name=unitCost]", cost);
  await page.click("main button[type=submit]");
}

const stockText = async (page) => (await page.locator("text=현재 재고").locator("..").innerText()).replace(/\s+/g, " ");
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

(async () => {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctxA.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await signup(a, `seller-a-${stamp}@example.com`, "에이상점");
  assert.match(await a.textContent("h1"), /에이상점님/);
  ok("signup → dashboard with business name");

  await a.goto(`${BASE}/products`);
  await a.waitForSelector("text=아직 등록된 상품이 없습니다");
  ok("empty product list shows onboarding state");

  await a.goto(`${BASE}/products/new`);
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품명을 입력해 주세요.");
  ok("create form shows Korean validation errors");

  await createProduct(a, { name: "오버핏 티셔츠", sku: "TS-BLK-M", option: "블랙 / M", stock: "20", safety: "5", lead: "10", cost: "8,500" });
  await a.waitForURL(/\/products\/[0-9a-f-]{36}\?notice=created/);
  const productUrl = a.url().split("?")[0];
  await a.waitForSelector("text=상품을 등록했습니다.");
  assert.match(await stockText(a), /20\s*개/);
  assert.match(await a.textContent("body"), /8,500원/);
  ok("product created with opening stock 20 and unit cost");

  await createProduct(a, { name: "중복", sku: "TS-BLK-M" });
  await a.waitForSelector("text=이미 등록된 SKU입니다");
  ok("duplicate SKU rejected with field error");

  await a.goto(productUrl);
  await a.fill("input[name=quantity]", "-16");
  await a.fill("input[name=note]", "출고 16개");
  await a.click("main form:has(input[name=quantity]) button[type=submit]");
  await a.waitForSelector("text=재고를 조정했습니다.");
  await a.waitForFunction(() => /현재 재고\s*4\s*개/.test(document.body.innerText));
  assert.match(await a.textContent("body"), /재고 부족/);
  ok("delta adjustment -16 → stock 4, badge '재고 부족'");

  await a.click("role=radio[name=/실사 재고로 맞추기/]");
  await a.fill("input[name=quantity]", "0");
  await a.click("main form:has(input[name=quantity]) button[type=submit]");
  await a.waitForFunction(() => /현재 재고\s*0\s*개/.test(document.body.innerText));
  assert.match(await a.textContent("body"), /품절/);
  const history = await a.locator("text=재고 변동 기록").locator("../..").innerText();
  assert.match(history, /초기 재고[\s\S]*\+20/);
  assert.match(history, /수동 조정[\s\S]*-16/);
  assert.match(history, /수동 조정[\s\S]*-4/);
  ok("stocktake to 0 → '품절'; history shows +20, -16, -4");
  await shot(a, "01-product-detail");

  await a.fill("input[name=quantity]", "abc");
  await a.click("main form:has(input[name=quantity]) button[type=submit]");
  await a.waitForSelector("text=수량은 정수로 입력해 주세요.");
  ok("invalid adjustment quantity rejected");

  await a.goto(`${productUrl}/edit`);
  await a.fill("input[name=safetyStock]", "3");
  await a.fill("input[name=leadTimeDays]", "14");
  await a.selectOption("select[name=status]", "inactive");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=변경 내용을 저장했습니다.");
  assert.match(await a.textContent("body"), /14일/);
  assert.match(await a.textContent("body"), /판매중지/);
  ok("edit safety stock / lead time / status");

  await createProduct(a, { name: "린넨 셔츠", sku: "LS-WHT-L", option: "화이트 / L", stock: "50", safety: "10" });
  await a.waitForURL(/notice=created/);
  await createProduct(a, { name: "에코백", sku: "BAG-01", stock: "8", safety: "10" });
  await a.waitForURL(/notice=created/);

  await a.goto(`${BASE}/products?q=셔츠`);
  let rows = await a.locator("table tbody tr").count();
  assert.equal(rows, 2);
  await a.goto(`${BASE}/products?q=${encodeURIComponent("a,b.or(id.eq.1)")}`);
  await a.waitForSelector("text=조건에 맞는 상품이 없습니다");
  await a.goto(`${BASE}/products?stock=low`);
  assert.equal(await a.locator("table tbody tr").count(), 1);
  assert.match(await a.locator("table tbody").innerText(), /에코백/);
  await a.goto(`${BASE}/products?status=active&stock=ok`);
  assert.match(await a.locator("table tbody").innerText(), /린넨 셔츠/);
  ok("search (name), injection-like search, and stock/status filters");
  await shot(a, "02-product-list");

  await a.goto(`${BASE}/dashboard`);
  const body = await a.textContent("body");
  assert.match(body, /전체 상품3개/);
  assert.match(body, /총 재고 수량58개/); // active only: 50 + 8
  assert.match(body, /재고 부족1개/); // inactive product excluded
  ok("dashboard summary: 3 products, 58 units (active), 1 low");
  await shot(a, "03-dashboard");

  for (const path of ["/inventory", "/billing", "/reorder", "/orders", "/integrations", "/settings"]) {
    const r = await a.goto(`${BASE}${path}`);
    assert.equal(r.status(), 200, path);
  }
  assert.match(await (await a.goto(`${BASE}/billing`), a.textContent("body")), /9,900원[\s\S]*19,900원[\s\S]*상품 무제한 등록/);
  ok("inventory, billing (Basic/Pro prices from DB), reorder pages render");

  // Plan limit: Basic = 50 products. Fill up to 50 directly in the DB (the
  // limit trigger still runs), then check the UI blocks the 51st.
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const { rows: [{ id: uidA }] } = await db.query("select id from auth.users where email = $1", [`seller-a-${stamp}@example.com`]);
  await db.query(
    `insert into public.products (user_id, name, sku, current_stock)
     select $1, '상품 ' || g, 'P-' || g, 0 from generate_series(4, 50) g`,
    [uidA],
  );
  await assert.rejects(
    db.query("insert into public.products (user_id, name, sku) values ($1, '초과', 'P-51')", [uidA]),
    /PLAN_PRODUCT_LIMIT_REACHED/,
  );
  await db.end();
  await a.goto(`${BASE}/products/new`);
  await a.waitForSelector("text=최대 50개까지 등록할 수 있습니다");
  ok("Basic plan limit: 51st product blocked in DB and UI");

  // Data isolation: a second seller cannot see seller A's product.
  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await signup(b, `seller-b-${stamp}@example.com`, "비상점");
  // Streaming (loading.tsx) fixes the HTTP status at 200 before notFound()
  // runs, so assert on what the user sees and that no data leaks.
  await b.goto(productUrl);
  await b.waitForSelector("text=상품을 찾을 수 없습니다");
  assert.doesNotMatch(await b.content(), /오버핏 티셔츠|TS-BLK-M|8,500/);
  await b.goto(`${BASE}/products`);
  await b.waitForSelector("text=아직 등록된 상품이 없습니다");
  await createProduct(b, { name: "B의 티셔츠", sku: "TS-BLK-M" }); // same SKU as A is fine
  await b.waitForURL(/notice=created/);
  ok("seller B: A's product shows not-found (no data), B's list is empty, same SKU allowed");

  await a.goto(productUrl);
  await a.click("main button:has-text('삭제')");
  await a.click("[role=alertdialog] button[type=submit]");
  await a.waitForURL(`${BASE}/products?notice=deleted`);
  await a.goto(productUrl);
  await a.waitForSelector("text=상품을 찾을 수 없습니다");
  ok("delete with confirmation");

  // Mobile navigation drawer.
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await m.context().addCookies(await ctxA.cookies());
  await m.goto(`${BASE}/products`);
  await m.click("button[aria-label='메뉴 열기']");
  await m.waitForSelector("role=dialog[name=메뉴]");
  await shot(m, "04-mobile-menu");
  await m.click("role=dialog >> text=재고 관리");
  await m.waitForURL(`${BASE}/inventory`);
  assert.equal(await m.locator("role=dialog[name=메뉴]").count(), 0);
  ok("mobile menu opens, navigates, and closes");

  await a.goto(`${BASE}/settings`);
  await a.click("aside button:has-text('로그아웃')");
  await a.waitForURL(/\/login/);
  await a.goto(`${BASE}/products`);
  await a.waitForURL(/\/login\?next=%2Fproducts/);
  ok("logout; protected page redirects to login");

  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  ok("no browser console errors");
  await browser.close();
  console.log(`\nALL ${step} CHECKS PASSED`);
})().catch((e) => {
  console.error("\nE2E FAILED:", e.message);
  process.exit(1);
});
