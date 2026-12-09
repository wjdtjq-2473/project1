// Dev/test only. End-to-end check of PHASE 9 (sales spike alert) against a
// running app in Mock mode (scripts/local-stack).
//   node scripts/e2e/phase9.e2e.cjs [screenshotDir] [guideImageDir]
// Uses the Mock seller "MOCK-SPIKE", whose first option sells 4× faster in the last days.
const { chromium } = require("playwright");
const { Client } = require("pg");
const assert = require("node:assert/strict");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.E2E_DB_URL ?? "postgres://postgres@127.0.0.1:54329/sp_e2e";
const SHOTS = process.argv[2];
const GUIDE = process.argv[3];
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

(async () => {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  globalThis.__page = a;
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  // ── Setup: sign up, connect the spike test seller, create all 6 products with 30 in stock.
  const email = `seller-p9-${stamp}@example.com`;
  await a.goto(`${BASE}/signup`);
  await a.fill("input[name=email]", email);
  await a.fill("input[name=businessName]", "급증상점");
  await a.fill("input[name=password]", "abcd1234");
  await a.fill("input[name=passwordConfirm]", "abcd1234");
  await a.check("input[name=agreeTerms]");
  await a.click("button[type=submit]");
  await a.waitForURL(/\/dashboard/);
  const uid = (await db.query(`select id from auth.users where email = $1`, [email])).rows[0].id;
  const spikeMails = async () =>
    (await db.query(`select subject, body_text from public.email_logs where user_id = $1 and kind = 'sales_spike' order by created_at`, [uid])).rows;
  const spikeState = async () => (await db.query(`select product_id from public.sales_spike_state where user_id = $1`, [uid])).rows.map((r) => r.product_id);

  await a.goto(`${BASE}/integrations`);
  await a.fill("input[name=vendorId]", "MOCK-SPIKE");
  await a.fill("input[name=accessKey]", "mock-access-key-0001");
  await a.fill("input[name=secretKey]", "mock-secret-key-0001");
  await a.click("main button[type=submit]:has-text('연결하기')");
  await a.waitForURL(/\/integrations\/bulk\?notice=connected/, { timeout: 60000 });
  const items = (await db.query(`select id, vendor_item_id from public.coupang_items where user_id = $1`, [uid])).rows;
  assert.equal(items.length, 6);
  for (const it of items) await a.fill(`input[name="stock_${it.id}"]`, "30");
  await a.click("button[type=submit]:has-text('고른 6개 상품 만들기')");
  await a.waitForURL(/\/dashboard\?notice=bulk_created&made=6/);
  const spiker = (
    await db.query(
      `select p.id from public.products p join public.coupang_items ci on ci.product_id = p.id where p.user_id = $1 and ci.vendor_item_id = 'MOCK-VI-1001'`,
      [uid],
    )
  ).rows[0].id;
  const other = (
    await db.query(
      `select p.id from public.products p join public.coupang_items ci on ci.product_id = p.id where p.user_id = $1 and ci.vendor_item_id = 'MOCK-VI-3001'`,
      [uid],
    )
  ).rows[0].id;
  ok("테스트 판매자 MOCK-SPIKE 연결 → 상품 6개 생성(재고 30개씩)");

  // ── 1. Dashboard: orange card with the one spiking option, numbers match the database.
  const card = a.locator("[data-spike-card]");
  await card.waitFor();
  assert.equal(await a.textContent("[data-spike-count]"), "1");
  assert.equal(await a.locator("[data-spike-row]").count(), 1);
  const row = await a.textContent("[data-spike-row]");
  assert.ok(row.includes("[테스트] 기본 반팔 티셔츠") && row.includes("블랙 / M"), row);
  const units = async (days) =>
    Number(
      (
        await db.query(
          `select coalesce(sum(quantity - canceled_quantity), 0) as n from public.order_items
            where product_id = $1 and status not in ('canceled', 'returned') and ordered_at >= now() - make_interval(days => $2)`,
          [spiker, days],
        )
      ).rows[0].n,
    );
  const [u3, u30] = [await units(3), await units(30)];
  const recent = Math.round((u3 / 3) * 10) / 10;
  const usual = Math.round(((u30 - u3) / 27) * 10) / 10;
  const ratio = Math.round((u3 / 3 / ((u30 - u3) / 27)) * 10) / 10;
  assert.ok(row.includes(`평소 하루 ${usual}개 → 최근 하루 ${recent}개 (${ratio}배)`), `${row} / ${usual} ${recent} ${ratio}`);
  assert.ok(row.includes(`지금 속도면 약 ${Math.floor(30 / (u3 / 3))}일 후 품절 (평소 속도면 ${Math.floor(30 / ((u30 - u3) / 27))}일)`), row);
  assert.ok((await card.textContent()).includes("추천 발주량은 최근 30일 평균으로 계산해요"));
  // The 30-day view and the spike must not contradict each other.
  const lead = Number((await db.query(`select lead_time_days from public.products where id = $1`, [spiker])).rows[0].lead_time_days);
  const daysNow = Math.floor(30 / (u3 / 3));
  assert.equal(await a.locator("[data-spike-before-arrival]").count(), daysNow <= lead ? 1 : 0, `days ${daysNow} vs lead ${lead}`);
  if ((await a.locator("[data-risk-card] >> text=지금은 품절 위험 상품이 없어요").count()) > 0) {
    assert.ok((await a.textContent("[data-risk-spike-note]")).includes("급증한 상품 1개"), "green card points to the spike");
  }
  if (GUIDE) {
    await card.scrollIntoViewIfNeeded();
    await a.evaluate(() => window.scrollBy(0, -16));
    await a.screenshot({ path: `${GUIDE}/g-11-spike.png` });
  }
  await shot(a, "p9-01-dashboard");
  ok(`대시보드 '판매 급증 1개': 평소 하루 ${usual}개 → 최근 하루 ${recent}개 (${ratio}배), DB 판매량과 일치`);

  // ── 2. Inventory and reorder pages mark the same product.
  await a.goto(`${BASE}/inventory`);
  await a.locator("table [data-spike-badge]").first().waitFor();
  assert.equal(await a.locator("table [data-spike-badge]").count(), 1);
  assert.ok((await a.locator("table tr:has([data-spike-badge])").textContent()).includes("블랙 / M"));
  await shot(a, "p9-02-inventory");
  await a.goto(`${BASE}/reorder?filter=all`);
  assert.equal(await a.locator("table [data-spike-badge]").count(), 1);
  ok("재고 관리·발주 추천 화면: 같은 상품 1개에만 '급증' 표시");

  // ── 3. One e-mail (test mode outbox), stored state.
  let mails = await spikeMails();
  assert.equal(mails.length, 1);
  assert.equal(mails[0].subject, "[StockPilot] 판매 급증: [테스트] 기본 반팔 티셔츠");
  assert.ok(mails[0].body_text.includes(`평소 하루 ${usual}개 → 최근 하루 ${recent}개`));
  assert.ok(mails[0].body_text.includes("추천 발주량은 최근 30일 평균"));
  assert.deepEqual(await spikeState(), [spiker]);
  await a.goto(`${BASE}/settings`);
  await a.locator("#outbox >> text=[StockPilot] 판매 급증: [테스트] 기본 반팔 티셔츠").waitFor();
  ok("판매 급증 메일 1통(테스트 모드 보낸 메일함에 표시)");

  // ── 4. The next check does not send it again.
  const triggerCheck = async () => {
    await a.goto(`${BASE}/products/${other}/edit`);
    await a.click("button[type=submit]:has-text('변경 내용 저장')");
    await a.waitForURL(new RegExp(`/products/${other}(\\?|$)`));
  };
  await triggerCheck();
  assert.equal((await spikeMails()).length, 1);
  ok("다음 검사(상품 저장) 때 같은 급증으로 다시 보내지 않음");

  // ── 5. Sales calm down → state cleared; spike again → alerted again.
  // Move the last 4 days of this product's orders 20 days back (and later forward again).
  const moved = (
    await db.query(
      `update public.order_items set ordered_at = ordered_at - interval '20 days' where product_id = $1 and ordered_at >= now() - interval '4 days' returning id`,
      [spiker],
    )
  ).rows.map((r) => r.id);
  assert.ok(moved.length > 0);
  await triggerCheck();
  assert.deepEqual(await spikeState(), [], "calm: state cleared");
  await a.goto(`${BASE}/dashboard`);
  assert.equal(await a.locator("[data-spike-card]").count(), 0, "no card when nothing spikes");
  const restore = () => db.query(`update public.order_items set ordered_at = ordered_at + interval '20 days' where id = any($1::uuid[])`, [moved]);
  await restore();
  await triggerCheck();
  mails = await spikeMails();
  assert.equal(mails.length, 2, "a new spike after calming down alerts again");
  ok("판매가 평소로 돌아가면 기록 초기화(카드 사라짐) → 다시 급증하면 다시 알림");

  // ── 6. Turning the setting off stops the e-mail but keeps the screen marks.
  await a.goto(`${BASE}/settings`);
  assert.equal(await a.isChecked("input[name=notifySpike]"), true, "on by default");
  await a.uncheck("input[name=notifySpike]");
  await a.click("button[type=submit]:has-text('알림 설정 저장')");
  await a.locator("text=알림 설정을 저장했습니다.").waitFor();
  await a.reload();
  assert.equal(await a.isChecked("input[name=notifySpike]"), false, "saved");
  assert.equal(await a.isChecked("input[name=notifyStockout]"), true, "other settings unchanged");
  await shot(a, "p9-03-settings");
  await db.query(`update public.order_items set ordered_at = ordered_at - interval '20 days' where id = any($1::uuid[])`, [moved]);
  await triggerCheck();
  await restore();
  await triggerCheck();
  assert.deepEqual(await spikeState(), [spiker], "spike still recorded");
  assert.equal((await spikeMails()).length, 2, "no e-mail while turned off");
  await a.goto(`${BASE}/dashboard`);
  await a.locator("[data-spike-card]").waitFor();
  ok("설정에서 '판매 급증' 끄기 → 저장 유지, 메일은 안 보내고 화면 표시는 유지");

  // ── 7. Mobile: the card fits.
  await a.setViewportSize({ width: 390, height: 844 });
  await a.reload();
  await a.locator("[data-spike-card]").waitFor();
  const overflow = await a.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `no horizontal scroll (${overflow})`);
  await shot(a, "p9-04-mobile");
  ok("휴대폰 화면(390px)에서도 카드가 가로로 넘치지 않음");

  assert.deepEqual(errors, []);
  ok("브라우저 오류 없음");

  await browser.close();
  await db.end();
  console.log(`\nPHASE 9 E2E: ${step} checks passed`);
})().catch(async (e) => {
  console.error(e);
  if (SHOTS && globalThis.__page) await globalThis.__page.screenshot({ path: `${SHOTS}/p9-FAIL.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
