// Dev/test only. End-to-end check of PHASE 6 (plans, reorder page + CSV,
// automatic sync, test data cleanup) against a running app (BASE_URL)
// backed by scripts/local-stack, in COUPANG_MODE=mock with CRON_SECRET set.
// Uses direct DB access (E2E_DB_URL) to set up history and simulate failures.
// Usage: CRON_SECRET=... node scripts/e2e/phase6.e2e.cjs [screenshotDir]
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
const CRON_SECRET = process.env.CRON_SECRET;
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

async function createProduct(page, p) {
  await page.goto(`${BASE}/products/new`);
  await page.fill("input[name=name]", p.name);
  await page.fill("input[name=sku]", p.sku);
  await page.fill("input[name=initialStock]", String(p.stock));
  await page.fill("input[name=safetyStock]", String(p.safety));
  await page.fill("input[name=leadTimeDays]", "7");
  if (p.unitCost) await page.fill("input[name=unitCost]", String(p.unitCost));
  await page.click("main button[type=submit]");
  await page.waitForSelector("text=상품을 등록했습니다.");
}

/** Clicks an ActionButton and waits for its result message. */
async function act(page, buttonText, expected) {
  await page.click(`main button:has-text('${buttonText}')`);
  await page.waitForSelector(`text=${expected}`);
}

/** Like act(), but only accepts the message shown next to that button (avoids matching older text on the page). */
async function actScoped(page, buttonText, expected) {
  const box = page.locator(`main div.space-y-2:has(> form button:has-text('${buttonText}'))`);
  await box.locator("button").click();
  await box.locator(`text=${expected}`).waitFor();
}

(async () => {
  assert.ok(CRON_SECRET, "CRON_SECRET must be set for this test (same value as the app's)");
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
  const a = await ctx.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  const email = `seller-p6-${stamp}@example.com`;
  await signup(a, email, "발주상점");
  const { rows: [{ id: userId }] } = await db.query(`select id from auth.users where email = $1`, [email]);

  const { rows: [sub] } = await db.query(
    `select s.plan_id, s.status, p.max_products from public.subscriptions s join public.plans p on p.id = s.plan_id where s.user_id = $1`,
    [userId],
  );
  assert.deepEqual(sub, { plan_id: "basic", status: "trialing", max_products: 50 });
  await a.goto(`${BASE}/billing`);
  await a.waitForSelector("text=무료 체험 중"); // PHASE 8-2 label for "trialing"
  assert.match(await a.textContent("main"), /Basic[\s\S]*9,900원[\s\S]*상품 최대 50개[\s\S]*Pro[\s\S]*19,900원[\s\S]*상품 무제한 등록/);
  await shot(a, "p6-01-billing");
  ok("new user starts on Basic (trialing, 50 products); billing shows Basic / Pro");

  // Products: one linked to a Mock option (sales history), one already low,
  // one whose name looks like a spreadsheet formula (CSV injection check).
  await createProduct(a, { name: "기본 반팔 티셔츠", sku: "TS-BLK-M", stock: 120, safety: 5, unitCost: 3000 });
  await createProduct(a, { name: "=HYPERLINK(\"http://evil\")", sku: "EVIL-1", stock: 1, safety: 5, unitCost: 1000 });
  await createProduct(a, { name: "넉넉한 상품", sku: "OK-1", stock: 500, safety: 5 });
  await db.query(`update public.products set tracking_started_at = now() - interval '20 days' where user_id = $1`, [userId]);

  await a.goto(`${BASE}/integrations`);
  await a.fill("input[name=vendorId]", "A00066666");
  await a.fill("input[name=accessKey]", "ak");
  await a.fill("input[name=secretKey]", "sk");
  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await afterConnect(a);
  await act(a, "1. 상품 불러오기", "쿠팡 옵션 6개를 불러왔습니다.");
  await a.goto(`${BASE}/integrations?link=unlinked`);
  await a.click("main tr:has-text('MOCK-VI-1001') >> text=연결하기");
  await a.waitForURL(/\/integrations\/items\//);
  await a.click("main li:has-text('TS-BLK-M') button:has-text('이 상품과 연결')");
  await a.waitForSelector("text=쿠팡 옵션을 내 상품과 연결했습니다.");
  await act(a, "2. 주문 불러오기", "건을 반영했습니다");
  const { rows: [{ current_stock: stockAfterSync }] } = await db.query(
    `select current_stock from public.products where user_id = $1 and sku = 'TS-BLK-M'`,
    [userId],
  );
  assert.ok(stockAfterSync < 120 && stockAfterSync > 0, "orders deducted stock");
  ok(`connected (Mock), linked MOCK-VI-1001, orders synced: stock 120 → ${stockAfterSync}`);

  // --- Reorder page ---------------------------------------------------------
  await a.goto(`${BASE}/reorder`);
  await a.waitForSelector("[data-testid=reorder-table]");
  const rowsText = await a.locator("[data-testid=reorder-table] tbody tr").allInnerTexts();
  assert.ok(rowsText[0].includes("재고 부족"), "most urgent (stockout) first");
  assert.ok(rowsText.some((t) => t.includes("EVIL-1")));
  assert.ok(!rowsText.some((t) => t.includes("OK-1")), "healthy product hidden by default");
  assert.match(await a.textContent("main"), /계산 방법[\s\S]*추천 발주량 = 하루 평균 × \(리드타임 \+ 7일\) \+ 안전 재고 − 현재 재고/);
  await shot(a, "p6-02-reorder");
  ok(`reorder page: ${rowsText.length} rows, stockout first, healthy hidden, formula explained`);

  await a.click("main nav >> text=전체");
  await a.waitForURL(/filter=all/);
  await a.waitForSelector("main tr:has-text('OK-1')");
  ok("'전체' filter shows every active product");

  // --- CSV --------------------------------------------------------------------
  const [download] = await Promise.all([a.waitForEvent("download"), a.click("main a:has-text('CSV 내려받기')")]);
  const buf = require("node:fs").readFileSync(await download.path());
  assert.equal(buf.subarray(0, 3).toString("hex"), "efbbbf", "UTF-8 BOM");
  const csv = buf.toString("utf8").slice(1);
  const lines = csv.trim().split("\r\n");
  assert.match(lines[0], /^상품명,옵션,SKU,상태,현재 재고,안전 재고,하루 평균 판매,품절까지\(일\),리드타임\(일\),추천 발주량,매입 단가\(원\),예상 금액\(원\)$/);
  const evil = lines.find((l) => l.includes("EVIL-1"));
  assert.ok(evil.startsWith(`"'=HYPERLINK(""http://evil"")"`), `formula neutralized: ${evil}`);
  assert.ok(lines.some((l) => l.includes("OK-1")), "CSV follows the selected filter");
  ok(`CSV: BOM, Korean header, ${lines.length - 1} rows, formula cell neutralized ('=...)`);

  const anon = await (await browser.newContext()).request.get(`${BASE}/reorder/export`, { maxRedirects: 0 });
  assert.ok([307, 308, 401].includes(anon.status()), `anonymous export blocked (${anon.status()})`);
  assert.ok(!(await anon.text()).includes("TS-BLK-M"));
  ok(`CSV export without login is blocked (${anon.status()})`);

  // --- Automatic sync ------------------------------------------------------------
  await a.goto(`${BASE}/integrations`);
  await a.waitForSelector("main section:has-text('자동 동기화') >> text=켜짐");
  await act(a, "지금 자동 동기화 실행(테스트)", "자동 동기화 테스트 완료");
  const { rows: [st1] } = await db.query(
    `select auto_sync_failures, last_order_synced_at is not null as o, last_product_synced_at is not null as p from public.integrations where user_id = $1`,
    [userId],
  );
  assert.deepEqual(st1, { auto_sync_failures: 0, o: true, p: true });
  await a.reload();
  await a.waitForSelector("main li:has-text('자동')");
  assert.ok((await a.locator("main li:has-text('자동')").count()) >= 2, "logs show automatic runs");
  ok("test button runs products → orders on the automatic path; logs labelled '자동'");

  // Simulate a provider that keeps failing (Mock vendor that raises API errors).
  await db.query(`update public.integrations set vendor_id = 'MOCK-API-ERROR' where user_id = $1`, [userId]);
  await a.reload();
  await actScoped(a, "지금 자동 동기화 실행(테스트)", "쿠팡 서버와 통신하지 못했습니다");
  await a.reload();
  await a.waitForSelector("text=최근 자동 동기화가 1번 연속 실패했습니다");
  await actScoped(a, "지금 자동 동기화 실행(테스트)", "쿠팡 서버와 통신하지 못했습니다");
  await a.reload();
  await a.waitForSelector("main li:has-text('자동 재시도 (2번째 시도)')");
  await actScoped(a, "지금 자동 동기화 실행(테스트)", "3번 연속 실패해 일시 중지했습니다");
  await a.reload();
  await a.waitForSelector("main section:has-text('자동 동기화') >> text=일시 중지됨");
  await a.waitForSelector("main button:has-text('지금 자동 동기화 실행(테스트)')");
  assert.ok(await a.locator("main button:has-text('지금 자동 동기화 실행(테스트)')").isDisabled());
  const { rows: [st2] } = await db.query(
    `select auto_sync_failures, auto_sync_paused_at is not null as paused, status from public.integrations where user_id = $1`,
    [userId],
  );
  assert.deepEqual(st2, { auto_sync_failures: 3, paused: true, status: "api_error" });
  const { rows: tries } = await db.query(
    `select trigger_source, attempt from public.sync_logs where user_id = $1 and status = 'failed' order by started_at`,
    [userId],
  );
  assert.deepEqual(tries.map((t) => `${t.trigger_source}#${t.attempt}`), ["schedule#1", "retry#2", "retry#3"]);
  await shot(a, "p6-03-auto-sync-paused");
  ok("3 consecutive failures: logged schedule#1 → retry#2 → retry#3, then paused with a warning");

  // Cron endpoint skips paused users and checks its secret.
  const cron = (job, auth) => fetch(`${BASE}/api/cron/sync?job=${job}`, { headers: auth ? { Authorization: auth } : {} });
  assert.equal((await cron("orders")).status, 401);
  assert.equal((await cron("orders", "Bearer wrong-secret-0000000000")).status, 401);
  assert.equal((await cron("everything", `Bearer ${CRON_SECRET}`)).status, 400);
  ok("cron endpoint: 401 without / with a wrong secret, 400 for an unknown job");

  // Fix the cause, resume, and let the cron endpoint run it.
  await db.query(`update public.integrations set vendor_id = 'A00066666' where user_id = $1`, [userId]);
  await act(a, "다시 시작", "자동 동기화를 다시 시작했습니다.");
  await db.query(`update public.integrations set last_order_synced_at = now() - interval '2 hours' where user_id = $1`, [userId]);
  const res = await cron("orders", `Bearer ${CRON_SECRET}`);
  assert.equal(res.status, 200);
  const summary = await res.json();
  assert.equal(summary.job, "orders");
  assert.ok(summary.success >= 1, JSON.stringify(summary));
  assert.ok(!JSON.stringify(summary).includes(userId), "no user data in response");
  const { rows: [st3] } = await db.query(
    `select auto_sync_failures, auto_sync_paused_at, status, last_order_synced_at > now() - interval '1 minute' as fresh from public.integrations where user_id = $1`,
    [userId],
  );
  assert.deepEqual(st3, { auto_sync_failures: 0, auto_sync_paused_at: null, status: "connected", fresh: true });
  ok(`resume + cron run: ${JSON.stringify(summary)}; failures reset, status back to connected`);

  await act(a, "자동 동기화 끄기", "자동 동기화를 껐습니다.");
  await a.waitForSelector("main section:has-text('자동 동기화') >> text=꺼짐");
  await db.query(`update public.integrations set last_order_synced_at = now() - interval '2 hours' where user_id = $1`, [userId]);
  const before = (await db.query(`select count(*)::int as n from public.sync_logs where user_id = $1`, [userId])).rows[0].n;
  assert.equal((await cron("orders", `Bearer ${CRON_SECRET}`)).status, 200);
  const after = (await db.query(`select count(*)::int as n from public.sync_logs where user_id = $1`, [userId])).rows[0].n;
  assert.equal(after, before, "cron skips users who turned automatic sync off");
  await act(a, "자동 동기화 켜기", "자동 동기화를 켰습니다.");
  ok("turning automatic sync off makes the cron skip this user; turning it on again works");

  // --- Test data cleanup ------------------------------------------------------
  const purgeCard = a.locator("main section:has-text('테스트 데이터 정리')");
  await purgeCard.locator("input[name=confirm]").fill("삭 제");
  await purgeCard.locator("button:has-text('테스트 데이터 모두 삭제')").click();
  await a.waitForSelector("text=확인을 위해 '삭제'를 정확히 입력해 주세요.");
  await purgeCard.locator("input[name=confirm]").fill("삭제");
  await purgeCard.locator("button:has-text('테스트 데이터 모두 삭제')").click();
  await a.waitForSelector("text=/테스트 데이터를 삭제했습니다. 주문 \\d+건, 쿠팡 옵션 6개를 지우고, 상품 1개의 재고를 테스트 전으로 되돌렸습니다./");
  await shot(a, "p6-04-purged");
  const { rows: [left] } = await db.query(
    `select (select count(*)::int from public.orders where user_id = $1) as orders,
            (select count(*)::int from public.coupang_items where user_id = $1) as items,
            (select count(*)::int from public.products where user_id = $1) as products,
            (select current_stock from public.products where user_id = $1 and sku = 'TS-BLK-M') as stock,
            (select status from public.integrations where user_id = $1) as status`,
    [userId],
  );
  assert.deepEqual(left, { orders: 0, items: 0, products: 3, stock: 120, status: "connected" });
  await a.goto(`${BASE}/inventory`);
  await a.waitForSelector("text=테스트 데이터 정리");
  ok("cleanup: wrong word refused; Mock orders/options deleted, stock back to 120, products and connection kept");

  // --- Isolation ------------------------------------------------------------
  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await signup(b, `seller-p6b-${stamp}@example.com`, "비상점");
  const csvB = await (await b.request.get(`${BASE}/reorder/export?filter=all`)).text();
  assert.ok(!csvB.includes("TS-BLK-M") && !csvB.includes("EVIL-1"), "B's CSV has none of A's products");
  await b.goto(`${BASE}/reorder`);
  await b.waitForSelector("text=판매 중인 상품이 없습니다");
  ok("another seller's reorder page and CSV contain none of these products");

  assert.deepEqual(errors, [], `console errors: ${errors.join(" | ")}`);
  ok("no browser console errors");

  await browser.close();
  await db.end();
  console.log(`\nALL ${step} CHECKS PASSED`);
})().catch((err) => {
  console.error("E2E FAILED:", err.message);
  process.exit(1);
});
