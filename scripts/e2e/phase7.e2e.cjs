// Dev/test only. End-to-end check of PHASE 7 against a running app (BASE_URL)
// backed by scripts/local-stack.
//   node scripts/e2e/phase7.e2e.cjs [screenshotDir]            (app in COUPANG_MODE=mock)
//   node scripts/e2e/phase7.e2e.cjs --live-off [screenshotDir] (app in COUPANG_MODE=live, beta switch off)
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
const LIVE_OFF = process.argv.includes("--live-off");
const SHOTS = process.argv.slice(2).find((a) => !a.startsWith("--"));
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function signup(page, email) {
  await page.goto(`${BASE}/signup`);
  await page.fill("input[name=email]", email);
  await page.fill("input[name=businessName]", "칠단계상점");
  await page.fill("input[name=password]", "abcd1234");
  await page.fill("input[name=passwordConfirm]", "abcd1234");
  await page.check("input[name=agreeTerms]");
  await page.click("button[type=submit]");
  await page.waitForURL(/\/dashboard/);
}

async function connect(page, extra = {}) {
  await page.goto(`${BASE}/integrations`);
  await page.fill("input[name=vendorId]", "A00077777");
  await page.fill("input[name=accessKey]", "ak-e2e");
  await page.fill("input[name=secretKey]", "sk-e2e");
  if (extra.expires) await page.fill("input[name=keyExpiresAt]", extra.expires);
  await page.click("main form:has(input[name=vendorId]) button[type=submit]");
}

const kstDate = (offsetDays) => new Date(Date.now() + 9 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

(async () => {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const email = `seller-p7-${stamp}@example.com`;
  await signup(a, email);
  const { rows: [{ id: userId }] } = await db.query(`select id from auth.users where email = $1`, [email]);

  if (LIVE_OFF) {
    await a.goto(`${BASE}/integrations`);
    await a.waitForSelector("text=실제 쿠팡 연동 모드 · 검증 전(베타)");
    await a.waitForSelector("text=COUPANG_LIVE_BETA=true");
    assert.match(await a.textContent("main"), /읽기만[\s\S]*등록된 IP에서 온 요청만/);
    await shot(a, "p7-live-off");
    ok("live mode shows the beta notice (read-only, IP registration, switch off)");
    await connect(a);
    await a.waitForSelector("text=실제 쿠팡 연동은 검증 전(베타)이라 꺼져 있습니다");
    const { rows: [row] } = await db.query(`select status, mode from public.integrations where user_id = $1`, [userId]);
    assert.equal(row.mode, "live");
    assert.notEqual(row.status, "connected");
    ok("connecting in live mode without the beta switch is refused with a clear message (no request sent)");
  } else {
    // Key expiry entered by the user.
    const expires = kstDate(100);
    await connect(a, { expires });
    await afterConnect(a);
    await a.waitForSelector(`text=${expires} · 100일 남음`);
    ok(`key expiry entered (${expires}) is shown with days left`);

    // Product linked to MOCK-VI-1001, registered 20 days ago, then orders.
    await a.goto(`${BASE}/products/new`);
    await a.fill("input[name=name]", "기본 반팔 티셔츠");
    await a.fill("input[name=sku]", "TS-P7");
    await a.fill("input[name=initialStock]", "200");
    await a.fill("input[name=safetyStock]", "5");
    await a.fill("input[name=leadTimeDays]", "7");
    await a.click("main button[type=submit]");
    await a.waitForSelector("text=상품을 등록했습니다.");
    await db.query(`update public.products set tracking_started_at = now() - interval '20 days' where user_id = $1`, [userId]);
    await a.goto(`${BASE}/integrations`);
    await a.click("main button:has-text('1. 상품 불러오기')");
    await a.waitForSelector("text=쿠팡 옵션 6개를 불러왔습니다.");
    await a.goto(`${BASE}/integrations?link=unlinked`);
    await a.click("main tr:has-text('MOCK-VI-1001') >> text=연결하기");
    await a.waitForURL(/\/integrations\/items\//);
    await a.click("main li:has-text('TS-P7') button:has-text('이 상품과 연결')");
    await a.waitForSelector("text=쿠팡 옵션을 내 상품과 연결했습니다.");
    await a.click("main button:has-text('2. 주문 불러오기')");
    await a.waitForSelector("text=건을 반영했습니다");

    const { rows: [exp] } = await db.query(
      `select coalesce(sum(oi.quantity - oi.canceled_quantity) filter (where oi.status <> 'canceled' and oi.ordered_at >= p.tracking_started_at), 0)::int as net,
              count(*) filter (where oi.canceled_quantity > 0 and oi.status <> 'canceled' and oi.sale_applied)::int as partial
         from public.order_items oi join public.products p on p.id = oi.product_id where oi.user_id = $1`,
      [userId],
    );
    const { rows: [{ current_stock }] } = await db.query(`select current_stock from public.products where user_id = $1`, [userId]);
    assert.equal(current_stock, 200 - exp.net);
    ok(`stock 200 → ${current_stock}: deductions minus partially canceled units (${exp.partial} partial-cancel lines applied)`);

    if (exp.partial > 0) {
      const { rows: [pl] } = await db.query(
        `select id, quantity, canceled_quantity from public.order_items where user_id = $1 and canceled_quantity > 0 and status <> 'canceled' and sale_applied order by ordered_at desc limit 1`,
        [userId],
      );
      const { rows: [{ n: pos }] } = await db.query(
        `select count(*)::int as n from public.order_items where user_id = $1 and ordered_at >= (select ordered_at from public.order_items where id = $2)`,
        [userId, pl.id],
      );
      await a.goto(`${BASE}/orders?days=30${pos > 30 ? `&page=${Math.ceil(pos / 30)}` : ""}`);
      const row = a.locator(`main tr[data-line-id="${pl.id}"]`);
      await row.waitFor();
      const text = (await row.innerText()).replace(/\s+/g, " ");
      assert.match(text, new RegExp(`취소 ${pl.canceled_quantity}`));
      assert.match(text, new RegExp(`-${pl.quantity} 차감 · ${pl.canceled_quantity}개 취소 복구`));
      await shot(a, "p7-orders-partial");
      ok(`orders page shows the partial cancel ("취소 ${pl.canceled_quantity}", "-${pl.quantity} 차감 · ${pl.canceled_quantity}개 취소 복구")`);
    } else {
      ok("no partial cancel in this run's mock data (skipped UI check)");
    }

    // Expiry warning (dashboard + integrations) when 5 days are left.
    await db.query(`update public.integrations set key_expires_at = $2, key_expiry_estimated = true where user_id = $1`, [userId, kstDate(5)]);
    await a.goto(`${BASE}/dashboard`);
    await a.waitForSelector("text=쿠팡 API 키가 5일 뒤 만료됩니다. (저장일 기준 추정)");
    await a.goto(`${BASE}/integrations`);
    await a.waitForSelector("text=쿠팡 API 키가 5일 뒤 만료됩니다.");
    await shot(a, "p7-expiry-warning");
    ok("expiry warning appears on the dashboard and integrations page 5 days before");

    // New keys without a date → estimated 180 days.
    await connect(a);
    await afterConnect(a);
    const { rows: [k] } = await db.query(`select key_expires_at::text as d, key_expiry_estimated as est from public.integrations where user_id = $1`, [userId]);
    assert.deepEqual(k, { d: kstDate(180), est: true });
    ok("new keys without a date: expiry estimated as today + 180 days");
  }

  assert.deepEqual(errors, [], `console errors: ${errors.join(" | ")}`);
  ok("no browser console errors");
  await browser.close();
  await db.end();
  console.log(`\nALL ${step} CHECKS PASSED`);
})().catch((err) => {
  console.error("E2E FAILED:", err.message);
  process.exit(1);
});
