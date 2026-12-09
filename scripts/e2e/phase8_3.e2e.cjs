// Dev/test only. End-to-end check of PHASE 8-3 (5-minute onboarding, stock-out loss,
// card-less trial, user guide) against a running app in Mock mode (scripts/local-stack).
//   node scripts/e2e/phase8_3.e2e.cjs [screenshotDir] [guideImageDir]
// guideImageDir (e.g. public/guide) receives the screenshots used by /guide.
// SKIP_GUIDE_IMAGES=1 skips the check that /guide images load (needed on the run
// that first creates them, before the app is rebuilt).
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
/** Guide picture: what a seller sees on a laptop screen (1280×800). */
const guideShot = async (page, name, locator) => {
  if (!GUIDE) return;
  if (locator) await locator.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${GUIDE}/${name}.png` });
};
const won = (s) => Number(String(s).replace(/[^\d]/g, ""));

(async () => {
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const a = await ctx.newPage();
  process.on("unhandledRejection", () => {});
  globalThis.__page = a;
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  // ── 1. Sign-up: trial terms shown, no card, straight to the dashboard with the checklist.
  const email = `seller-p83-${stamp}@example.com`;
  await a.goto(`${BASE}/signup`);
  const points = await a.textContent("[data-trial-points]");
  for (const t of ["30일 무료", "카드 없이 시작", "언제든 해지"]) assert.ok(points.includes(t), `signup shows ${t}`);
  await a.fill("input[name=email]", email);
  await a.fill("input[name=businessName]", "가이드상점");
  await a.fill("input[name=password]", "abcd1234");
  await a.fill("input[name=passwordConfirm]", "abcd1234");
  await a.check("input[name=agreeTerms]");
  await guideShot(a, "g-01-signup");
  await a.click("button[type=submit]");
  await a.waitForURL(/\/dashboard\?notice=welcome/);
  const uid = (await db.query(`select id from auth.users where email = $1`, [email])).rows[0].id;
  const sub = (await db.query(`select status, billing_key_encrypted from public.subscriptions where user_id = $1`, [uid])).rows[0];
  assert.deepEqual(sub, { status: "trialing", billing_key_encrypted: null });
  await a.locator("text=카드는 지금 등록하지 않아도 됩니다").waitFor();
  assert.equal(await a.locator("[data-onboarding] [data-done=true]").count(), 0);
  assert.equal(await a.locator("[data-onboarding] [data-step]").count(), 4);
  await guideShot(a, "g-02-dashboard-start");
  await shot(a, "p83-01-welcome-checklist");
  ok("가입: '30일 무료·카드 없이·언제든 해지' 표시 → 카드 없이 대시보드, 체험 시작, 시작하기 4단계(0/4)");

  // ── 2. Connect (Mock) → products and 30 days of orders are pulled in automatically → bulk screen.
  await a.goto(`${BASE}/integrations`);
  await a.fill("input[name=vendorId]", "A00012345");
  await a.fill("input[name=accessKey]", "mock-access-key-0001");
  await a.fill("input[name=secretKey]", "mock-secret-key-0001");
  await guideShot(a, "g-03-connect", a.locator("form").first());
  const t0 = Date.now();
  await a.click("main button[type=submit]:has-text('연결하기')");
  await a.waitForURL(/\/integrations\/bulk\?notice=connected/, { timeout: 60000 });
  const items = (await db.query(`select id, vendor_item_id, item_name, option_name, product_id from public.coupang_items where user_id = $1 order by item_name, vendor_item_id`, [uid])).rows;
  assert.equal(items.length, 6);
  const orderCount = Number((await db.query(`select count(*) from public.orders where user_id = $1`, [uid])).rows[0].count);
  assert.ok(orderCount > 30, `30 days of orders pulled (${orderCount})`);
  await a.locator("text=상품과 최근 30일 주문을 불러왔습니다").waitFor();
  ok(`쿠팡 연결(Mock) 한 번에 상품 6개·주문 ${orderCount}건 자동 불러오기 → 상품 만들기 화면 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);

  // ── 3. Bulk create: validation keeps the input; then 5 products linked by option id.
  const [i1, i2, i3, i4, i5, i6] = items;
  assert.equal(await a.locator("tr[data-item-id]").count(), 6);
  await a.fill(`input[name="stock_${i1.id}"]`, "1");
  await a.fill(`input[name="price_${i1.id}"]`, "15,000");
  await a.fill(`input[name="cost_${i1.id}"]`, "9000");
  await a.fill(`input[name="stock_${i2.id}"]`, "2");
  await a.fill(`input[name="price_${i2.id}"]`, "12000");
  await a.fill(`input[name="stock_${i3.id}"]`, "0");
  await a.fill(`input[name="stock_${i4.id}"]`, "500");
  await a.uncheck(`input[name=pick][value="${i6.id}"]`);
  await a.click("button[type=submit]:has-text('고른 5개 상품 만들기')");
  await a.locator("text=입력한 내용을 확인해 주세요").waitFor();
  assert.equal(await a.inputValue(`input[name="price_${i1.id}"]`), "15,000", "values kept after an error");
  assert.equal(Number((await db.query(`select count(*) from public.products where user_id = $1`, [uid])).rows[0].count), 0);
  await a.fill(`input[name="stock_${i5.id}"]`, "500");
  await guideShot(a, "g-04-bulk", a.locator("table"));
  await shot(a, "p83-02-bulk");
  await a.click("button[type=submit]:has-text('고른 5개 상품 만들기')");
  await a.waitForURL(/\/dashboard\?notice=bulk_created&made=5&skipped=0/);
  const prods = (await db.query(`select p.id, p.name, p.sku, p.option_name, p.current_stock, p.sale_price, p.unit_cost, ci.id as item_id, ci.vendor_item_id from public.products p join public.coupang_items ci on ci.product_id = p.id where p.user_id = $1`, [uid])).rows;
  assert.equal(prods.length, 5);
  for (const p of prods) {
    const it = items.find((x) => x.id === p.item_id);
    assert.equal(p.sku, `CP-${it.vendor_item_id}`, "linked by option id (SKU from vendor_item_id)");
    assert.equal(p.name, it.item_name);
    assert.equal(p.option_name, it.option_name);
  }
  const stockOf = (itemId) => prods.find((p) => p.item_id === itemId).current_stock;
  assert.deepEqual([i1, i2, i3, i4, i5].map((x) => stockOf(x.id)), [1, 2, 0, 500, 500], "past orders do not reduce the entered stock");
  assert.equal(Number(prods.find((p) => p.item_id === i1.id).sale_price), 15000);
  assert.equal(Number(prods.find((p) => p.item_id === i1.id).unit_cost), 9000);
  assert.equal((await db.query(`select product_id from public.coupang_items where id = $1`, [i6.id])).rows[0].product_id, null, "unchecked option stays unlinked");
  ok("일괄 생성: 오류 시 입력 유지, 체크한 5개만 생성, 옵션 ID로 연결(SKU=CP-옵션ID), 입력한 재고 그대로(지난 주문 미차감)");

  // ── 4. Dashboard: checklist done, big risk card with money; reorder page agrees.
  await a.locator("text=상품 5개를 만들고 쿠팡 옵션과 연결했습니다").waitFor();
  assert.equal(await a.locator("[data-onboarding]").count(), 0, "checklist hidden when all steps are done");
  const riskCount = Number(await a.textContent("[data-risk-count]"));
  assert.ok(riskCount >= 3, `low-stock products are at risk (${riskCount})`);
  const dashLoss = won(await a.textContent("[data-risk-loss]"));
  assert.ok(dashLoss > 0);
  assert.equal(dashLoss % 1000, 0, "price × units with 1,000원 prices");
  await a.locator("[data-risk-card] >> text=판매가를 입력하면 손해 금액을 보여 드려요").waitFor();
  await guideShot(a, "g-05-dashboard-risk");
  await shot(a, "p83-03-risk-card");
  await a.click("text=무엇을 얼마나 주문할지 보기");
  await a.waitForURL(/\/reorder/);
  const reorderLoss = won(await a.textContent("[data-loss-total] p:nth-child(2)"));
  assert.equal(reorderLoss, dashLoss, "dashboard and reorder page show the same amount");
  const row3 = a.locator(`tr[data-product-id="${prods.find((p) => p.item_id === i3.id).id}"]`);
  await row3.locator("text=판매가 입력").waitFor();
  await guideShot(a, "g-06-reorder", a.locator("table"));
  await shot(a, "p83-04-reorder-loss");
  ok(`대시보드 '품절 위험 상품 ${riskCount}개 · 약 ${dashLoss.toLocaleString("ko-KR")}원', 판매가 없는 상품 안내, 발주 추천 합계와 일치`);

  // ── 5. Add the missing sale price → the "enter a price" hint disappears.
  const p3 = prods.find((p) => p.item_id === i3.id);
  await a.goto(`${BASE}/products/${p3.id}/edit`);
  await a.fill("input[name=salePrice]", "8000");
  await a.fill("input[name=unitCost]", "5000");
  await guideShot(a, "g-07-product-edit", a.locator("input[name=salePrice]"));
  await a.click("main button[type=submit]:has-text('변경 내용 저장')");
  await a.waitForURL(new RegExp(`/products/${p3.id}(\\?|$)`));
  assert.equal(Number((await db.query(`select sale_price from public.products where id = $1`, [p3.id])).rows[0].sale_price), 8000);
  await a.locator("text=판매가").first().waitFor();
  await a.goto(`${BASE}/dashboard`);
  const dashLoss2 = won(await a.textContent("[data-risk-loss]"));
  assert.ok(dashLoss2 > dashLoss, "loss grows once the price is known");
  assert.equal(await a.locator("[data-risk-card] >> text=판매가를 입력하면").count(), 0);
  ok(`판매가 입력 → 손해 금액에 포함(약 ${dashLoss2.toLocaleString("ko-KR")}원), 안내 문구 사라짐`);

  // ── 6. Remaining guide pictures: stock adjust, alerts, billing.
  await a.goto(`${BASE}/products/${p3.id}`);
  await guideShot(a, "g-08-stock-adjust", a.locator("form:has(button:has-text('재고 조정'))"));
  await a.goto(`${BASE}/settings`);
  await guideShot(a, "g-09-alerts", a.locator("form:has(button:has-text('알림 설정 저장'))"));
  await a.goto(`${BASE}/billing`);
  await a.locator("text=카드 등록 (결제되지 않습니다)").waitFor();
  await guideShot(a, "g-10-billing");
  ok("가이드용 화면(재고 조정·알림·구독) 확인");

  // ── 7. Read-only accounts cannot bulk create.
  await db.query(`update public.subscriptions set status = 'expired' where user_id = $1`, [uid]);
  await a.goto(`${BASE}/integrations/bulk`);
  await a.fill(`input[name="stock_${i6.id}"]`, "3");
  await a.click("button[type=submit]:has-text('고른 1개 상품 만들기')");
  await a.locator("main >> text=보기만 가능한 상태입니다").first().waitFor();
  assert.equal((await db.query(`select product_id from public.coupang_items where id = $1`, [i6.id])).rows[0].product_id, null);
  await db.query(`update public.subscriptions set status = 'trialing' where user_id = $1`, [uid]);
  ok("보기만 가능 상태에서는 일괄 생성이 서버에서 거부됨");

  // ── 8. The guide is public, has every chapter, and prints without the header.
  const guest = await browser.newContext({ viewport: { width: 1280, height: 800 } }).then((c) => c.newPage());
  const res = await guest.goto(`${BASE}/guide`);
  assert.equal(res.status(), 200);
  const guide = await guest.textContent("main");
  for (const t of ["시작하기 전에", "가입하기", "쿠팡 API 키 받기", "쿠팡 연결하기", "상품 한 번에 만들기", "품절 위험 확인하기", "발주 추천 읽는 법", "판매가 넣기", "재고 맞추기", "알림 받기", "구독·결제·해지", "자주 묻는 질문", "용어 풀이", "180일", "사업자 인증"]) {
    assert.ok(guide.includes(t), `guide has ${t}`);
  }
  if (process.env.SKIP_GUIDE_IMAGES !== "1") {
    const imgs = await guest.$$eval("main img", (els) => els.map((e) => e.getAttribute("src")));
    assert.equal(imgs.length, 11);
    for (const src of imgs) {
      const r = await guest.request.get(new URL(src, BASE).toString());
      assert.equal(r.status(), 200, `image ${src}`);
    }
  }
  await guest.emulateMedia({ media: "print" });
  assert.equal(await guest.locator("header.guide-noprint").isVisible(), false, "header hidden when printing");
  await guest.emulateMedia({ media: "screen" });
  await guest.screenshot({ path: SHOTS ? `${SHOTS}/p83-05-guide.png` : "/dev/null" }).catch(() => {});
  ok("사용 가이드(/guide): 로그인 없이 열림, 13개 장·핵심 안내 포함, 그림 11장 로드, 인쇄 시 머리말 숨김");

  assert.deepEqual(errors, []);
  ok("브라우저 오류 없음");

  await browser.close();
  await db.end();
  console.log(`\nPHASE 8-3 E2E: ${step} checks passed`);
})().catch(async (e) => {
  console.error(e);
  if (SHOTS && globalThis.__page) await globalThis.__page.screenshot({ path: `${SHOTS}/p83-FAIL.png`, fullPage: true }).catch(() => {});
  process.exit(1);
});
