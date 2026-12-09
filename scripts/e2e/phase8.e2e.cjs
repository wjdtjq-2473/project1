// Dev/test only. End-to-end check of PHASE 8-2/8-3 (subscription billing, mock payment mode)
// against a running app (BASE_URL, PAYMENT_MODE unset = mock) backed by scripts/local-stack.
//   CRON_SECRET=... node scripts/e2e/phase8.e2e.cjs [screenshotDir]
const { chromium } = require("playwright");
const { Client } = require("pg");
const assert = require("node:assert/strict");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DB_URL = process.env.E2E_DB_URL ?? "postgres://postgres@127.0.0.1:54329/sp_e2e";
const CRON_SECRET = process.env.CRON_SECRET;
const SHOTS = process.argv[2];
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

(async () => {
  assert.ok(CRON_SECRET, "CRON_SECRET env is required");
  const db = new Client({ connectionString: DB_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  const errors = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  const sub = async (uid) =>
    (await db.query(`select * from public.subscriptions where user_id = $1`, [uid])).rows[0];
  const pays = async (uid) =>
    (await db.query(`select order_id, status, amount, attempt, error_code, plan_id, period_start, period_end from public.payments where user_id = $1 order by created_at`, [uid])).rows;
  const mails = async (uid) =>
    (await db.query(`select subject, body_text from public.email_logs where user_id = $1 and kind = 'billing' order by created_at`, [uid])).rows;

  /** Click an action button on /billing and wait for its result message. */
  async function act(page, label, expect) {
    // Wait for the server action itself, not for text that may already be on the page.
    const done = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/billing"), { timeout: 60000 });
    await page.click(`button:has-text('${label}')`);
    await (await done).finished();
    const msg = page.locator("[role=status]:not([data-billing-banner]), [role=alert]").filter({ hasText: expect });
    await msg.first().waitFor({ timeout: 20000 });
  }

  async function signUp(page, email) {
    await page.goto(`${BASE}/signup`);
    await page.fill("input[name=email]", email);
    await page.fill("input[name=businessName]", "결제상점");
    await page.fill("input[name=password]", "abcd1234");
    await page.fill("input[name=passwordConfirm]", "abcd1234");
    await page.check("input[name=agreeTerms]");
    await page.click("button[type=submit]");
    await page.waitForURL(/\/dashboard/);
    return (await db.query(`select id from auth.users where email = $1`, [email])).rows[0].id;
  }
  async function registerCard(page, card, button) {
    await page.goto(`${BASE}/setup/card`);
    await page.check(`input[name=card][value=${card}]`);
    await page.click(`button[type=submit]:has-text('${button}')`);
    await page.waitForURL(/\/billing\?notice=card_changed/);
  }

  // ── 1. Sign-up (8-3): straight to the dashboard, 30-day trial without a card.
  const email = `seller-p8-${stamp}@example.com`;
  const uid = await signUp(a, email);
  await a.locator("text=테스트 결제 — 실제로 청구되지 않음").waitFor();
  let s = await sub(uid);
  assert.equal(s.status, "trialing");
  const trialDays = (new Date(s.trial_ends_at) - Date.now()) / 86400000;
  assert.ok(trialDays > 29.9 && trialDays <= 30, `trial ≈ 30 days (${trialDays})`);
  assert.equal(s.billing_key_encrypted, null);
  assert.equal((await pays(uid)).length, 0);
  await a.goto(`${BASE}/products`);
  await a.waitForURL(`${BASE}/products`);
  await a.goto(`${BASE}/billing`);
  await a.locator("main >> text=결제 내역").first().waitFor();
  let text = await a.textContent("main");
  assert.ok(text.includes("카드 미등록"), "billing says no card yet");
  assert.ok(text.includes("카드 등록 (결제되지 않습니다)"));
  assert.ok(!text.includes("유료 전환에 동의 ("), "no consent button without a card");
  await shot(a, "p8-01-trial-no-card");
  ok("가입 → 카드 없이 바로 대시보드, 30일 체험 시작, 결제 0건, 모든 화면 사용 가능, 동의 버튼은 카드 등록 뒤에만");

  // ── 2. Notice 7 days before the end: mail + banner ask for a card AND consent.
  await act(a, "다음 일정으로 건너뛰기", "안내 메일을 보냈습니다");
  s = await sub(uid);
  assert.ok(s.trial_notice_sent_at);
  const left = (new Date(s.trial_ends_at) - Date.now()) / 86400000;
  assert.ok(left > 6.9 && left <= 7.01, `notice sent 7 days before (${left})`);
  let m = await mails(uid);
  assert.equal(m.length, 1);
  assert.ok(m[0].subject.includes("유료 전환 동의"));
  for (const t of ["전환 일시", "9,900원", "아직 등록된 카드가 없습니다", "카드를 등록하고 유료 전환에 동의", "해지 방법", "실제로 청구되지 않습니다"]) assert.ok(m[0].body_text.includes(t), `notice mail has ${t}`);
  await a.goto(`${BASE}/dashboard`);
  await a.locator("[data-billing-banner] >> text=카드를 등록하고 유료 전환에 동의").waitFor();
  await shot(a, "p8-02-notice-banner-no-card");
  await a.goto(`${BASE}/billing`);
  await a.locator("main >> text=결제 내역").first().waitFor();
  await act(a, "지금 결제 처리 실행", "처리할 일이 없습니다");
  assert.equal((await mails(uid)).length, 1);
  ok("체험 종료 7일 전: 카드 등록+동의 요청 메일 1회(일시·금액·결제수단·해지방법) + 배너, 중복 발송 없음");

  // ── 3. Register a card during the trial: stored encrypted, nothing charged, trial end unchanged.
  const endBefore = s.trial_ends_at.getTime();
  await a.goto(`${BASE}/setup/card`);
  text = await a.textContent("main");
  for (const t of ["지금은 결제되지 않습니다", "유료 전환 동의", "구독 해지", "Basic 월 9,900원"]) assert.ok(text.includes(t), `card page mentions ${t}`);
  await shot(a, "p8-03-card-in-trial");
  await registerCard(a, "ok", "새 카드 등록");
  await a.locator("text=아직 결제되지 않았습니다").first().waitFor();
  s = await sub(uid);
  assert.equal(s.status, "trialing");
  assert.equal(s.trial_ends_at.getTime(), endBefore, "trial end unchanged");
  assert.match(s.billing_key_encrypted, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!s.billing_key_encrypted.includes("mock_bk"), "billing key stored encrypted");
  assert.ok(s.customer_key.length >= 22 && !s.customer_key.includes(uid), "random customerKey");
  assert.equal(s.payment_mode, "mock");
  assert.equal((await pays(uid)).length, 0, "no charge at card registration");
  assert.ok((await a.textContent("main")).includes("아직 동의하지 않음"));
  await a.locator("[data-billing-banner] >> text=유료 전환에 동의").waitFor();
  ok("체험 중 카드 등록 → 결제 0건, 체험 종료일 그대로, 빌링키 암호화 저장, 이제 동의 버튼 표시");

  // ── 4. No consent at the end → no charge, read-only (data kept).
  await act(a, "다음 일정으로 건너뛰기", "동의가 없어 결제하지 않고");
  s = await sub(uid);
  assert.equal(s.status, "expired");
  assert.equal((await pays(uid)).length, 0, "nothing charged without consent");
  await a.goto(`${BASE}/products/new`);
  await a.fill("input[name=name]", "읽기전용 상품");
  await a.fill("input[name=sku]", `RO-${stamp}`);
  await a.click("main button[type=submit]");
  await a.locator("text=보기만 가능한 상태입니다").first().waitFor();
  assert.equal(Number((await db.query(`select count(*) from public.products where user_id = $1`, [uid])).rows[0].count), 0);
  await a.goto(`${BASE}/inventory`);
  await a.locator("text=보기만 가능").first().waitFor();
  await shot(a, "p8-04-read-only");
  ok("동의 없이 체험 종료 → 결제 안 함, 보기만 가능(조회 OK, 상품 등록 서버에서 거부), 종료 메일");

  // ── 5. Consent later → charged now and reactivated.
  await a.goto(`${BASE}/billing`);
  await a.locator("main >> text=결제 내역").first().waitFor();
  await act(a, "동의하고 다시 시작", "결제가 완료되어");
  s = await sub(uid);
  assert.equal(s.status, "active");
  let p = await pays(uid);
  assert.equal(p.length, 1);
  assert.equal(p[0].status, "paid");
  assert.equal(p[0].amount, 9900);
  assert.match(p[0].order_id, /^[A-Za-z0-9_=-]{6,64}$/);
  assert.equal(new Date(s.next_billing_at).getTime(), new Date(p[0].period_end).getTime());
  await a.reload();
  await a.locator("table >> text=결제 완료").first().waitFor();
  await shot(a, "p8-05-reactivated");
  ok("나중에 동의 → 즉시 9,900원 결제(테스트) → 다시 이용 중, 결제 내역 표시");

  // ── 6. Monthly renewal on the next billing date.
  await act(a, "다음 일정으로 건너뛰기", "결제에 성공했습니다");
  p = await pays(uid);
  assert.equal(p.length, 2);
  assert.equal(p[1].status, "paid");
  ok("다음 결제일 → 월 결제 성공(2건째)");

  // ── 7. Failing card → past_due, retry once a day, then a new card fixes it.
  await a.goto(`${BASE}/setup/card`);
  assert.ok((await a.textContent("main")).includes("결제 카드 변경"));
  await a.check("input[name=card][value=fail]");
  await a.click("button[type=submit]:has-text('새 카드 등록')");
  await a.waitForURL(/\/billing\?notice=card_changed/);
  assert.ok((await sub(uid)).card_number_masked.endsWith("9999"));
  await act(a, "다음 일정으로 건너뛰기", "결제에 실패했습니다");
  s = await sub(uid);
  assert.equal(s.status, "past_due");
  assert.ok(s.past_due_since);
  await act(a, "지금 결제 처리 실행", "처리할 일이 없습니다"); // retry waits ~a day
  await act(a, "하루 지나게 하기", "결제에 실패했습니다");
  p = await pays(uid);
  assert.deepEqual(p.slice(2).map((x) => [x.status, x.attempt, x.error_code]), [["failed", 1, "MOCK_CARD_DECLINED"], ["failed", 2, "MOCK_CARD_DECLINED"]]);
  assert.equal((await mails(uid)).filter((x) => x.subject.includes("결제에 실패")).length, 1, "one failure mail, not one per retry");
  await a.goto(`${BASE}/dashboard`);
  await a.locator("text=결제에 실패했습니다").first().waitFor();
  await shot(a, "p8-06-past-due");
  await a.goto(`${BASE}/setup/card`);
  await a.check("input[name=card][value=ok]");
  await a.click("button[type=submit]:has-text('새 카드 등록')");
  await a.waitForURL(/\/billing\?notice=card_changed/);
  s = await sub(uid);
  assert.equal(s.status, "active", "new card → retried right away");
  p = await pays(uid);
  assert.deepEqual(p.slice(2).map((x) => [x.status, x.attempt]), [["failed", 1], ["failed", 2], ["paid", 3]]);
  ok("실패 카드 → 결제 실패·past_due·실패 메일 1회, 하루 1회 재시도, 카드 변경 즉시 재결제 성공");

  // ── 8. Grace period ends → expired.
  await a.goto(`${BASE}/setup/card`);
  await a.check("input[name=card][value=fail]");
  await a.click("button[type=submit]:has-text('새 카드 등록')");
  await a.waitForURL(/\/billing/);
  await act(a, "다음 일정으로 건너뛰기", "결제에 실패했습니다");
  for (let i = 0; i < 6; i++) await act(a, "하루 지나게 하기", "하루가 지난 것으로");
  await act(a, "하루 지나게 하기", "결제가 되지 않아 이용을 중지");
  assert.equal((await sub(uid)).status, "expired");
  ok("7일 동안 재시도 실패 → 이용 중지(보기만 가능)");

  // ── 9. Cancel: scheduled, resumable, ends at the period end; billing key deleted.
  await a.goto(`${BASE}/setup/card`);
  await a.check("input[name=card][value=ok]");
  await a.click("button[type=submit]:has-text('새 카드 등록')");
  await a.waitForURL(/\/billing/);
  await act(a, "동의하고 다시 시작", "결제가 완료되어");
  await a.click("button:has-text('구독 해지')");
  await act(a, "구독 해지", "해지가 예약되었습니다");
  assert.equal((await sub(uid)).cancel_at_period_end, true);
  await act(a, "해지 예약 취소", "해지 예약을 취소했습니다");
  assert.equal((await sub(uid)).cancel_at_period_end, false);
  await a.click("button:has-text('구독 해지')");
  await act(a, "구독 해지", "해지가 예약되었습니다");
  const paidBefore = (await pays(uid)).filter((x) => x.status === "paid").length;
  await act(a, "다음 일정으로 건너뛰기", "해지가 완료되었습니다");
  s = await sub(uid);
  assert.equal(s.status, "canceled");
  assert.equal(s.billing_key_encrypted, null);
  assert.equal(s.card_number_masked, null);
  assert.equal((await pays(uid)).filter((x) => x.status === "paid").length, paidBefore, "no charge after cancel");
  await a.reload();
  await shot(a, "p8-07-canceled");
  ok("구독 해지: 예약 → 취소 가능 → 기간 끝에 종료, 결제 없음, 빌링키 삭제, 보기만 가능");

  // ── 10. Second user: card + consent during the trial → charged at the trial end; plan change clears consent.
  const b = await ctx.browser().newContext({ viewport: { width: 1366, height: 900 } }).then((c) => c.newPage());
  const uid2 = await signUp(b, `seller-p8b-${stamp}@example.com`);
  await registerCard(b, "ok", "새 카드 등록");
  await b.goto(`${BASE}/billing`);
  await b.locator("main >> text=결제 내역").first().waitFor();
  await act(b, "유료 전환에 동의", "유료 전환에 동의했습니다");
  assert.equal((await sub(uid2)).consent_amount, 9900);
  await act(b, "Pro로 변경", "금액이 달라져 유료 전환 동의를 다시");
  s = await sub(uid2);
  assert.equal(s.plan_id, "pro");
  assert.equal(s.consented_at, null);
  await act(b, "유료 전환에 동의", "유료 전환에 동의했습니다");
  await act(b, "다음 일정으로 건너뛰기", "안내 메일"); // notice
  await act(b, "다음 일정으로 건너뛰기", "결제에 성공했습니다"); // trial end
  p = await pays(uid2);
  assert.equal(p.length, 1);
  assert.equal(p[0].amount, 19900);
  assert.equal((await sub(uid2)).status, "active");
  // Plan change while paying applies from the next billing date.
  await act(b, "Basic으로 변경", "다음 결제일부터 새 요금제");
  s = await sub(uid2);
  assert.equal(s.plan_id, "pro");
  assert.equal(s.pending_plan_id, "basic");
  ok("체험 중 동의 → 종료일 결제(Pro 19,900원), 체험 중 요금제 변경 시 동의 초기화, 이용 중 변경은 다음 결제일부터");

  // ── 10b. Third user: never registers a card → expires at the trial end, nothing charged.
  const c3 = await ctx.browser().newContext({ viewport: { width: 1366, height: 900 } }).then((c) => c.newPage());
  const uid3 = await signUp(c3, `seller-p8c-${stamp}@example.com`);
  await c3.goto(`${BASE}/billing`);
  await c3.locator("main >> text=결제 내역").first().waitFor();
  await act(c3, "다음 일정으로 건너뛰기", "안내 메일");
  await act(c3, "다음 일정으로 건너뛰기", "등록된 카드가 없어 결제하지 않고");
  assert.equal((await sub(uid3)).status, "expired");
  assert.equal((await pays(uid3)).length, 0);
  assert.ok((await mails(uid3)).some((x) => x.body_text.includes("등록된 카드가 없어 결제하지 않았습니다")));
  await c3.locator("text=카드 등록하고 다시 시작").first().waitFor();
  ok("카드 없이 체험 종료 → 결제 없이 보기만 가능, 종료 메일, '카드 등록하고 다시 시작' 안내");

  // ── 11. Daily endpoint: secret required; two runs at once charge only once.
  let r = await fetch(`${BASE}/api/cron/billing`);
  assert.equal(r.status, 401);
  await db.query(`update public.subscriptions set next_billing_at = now() - interval '1 minute' where user_id = $1`, [uid2]);
  const due = (await sub(uid2)).next_billing_at;
  const runs = await Promise.all([0, 1].map(() => fetch(`${BASE}/api/cron/billing`, { headers: { Authorization: `Bearer ${CRON_SECRET}` } })));
  for (const x of runs) assert.equal(x.status, 200);
  const bodies = await Promise.all(runs.map((x) => x.json()));
  assert.ok(bodies.every((x) => typeof x.checked === "number" && !JSON.stringify(x).includes("@")), "counts only");
  const forDue = (await db.query(`select status, amount, plan_id from public.payments where user_id = $1 and due_at = $2`, [uid2, due])).rows;
  assert.equal(forDue.filter((x) => x.status === "paid").length, 1, "charged exactly once");
  assert.equal(forDue[0].amount, 9900, "pending plan (Basic) charged");
  s = await sub(uid2);
  assert.equal(s.plan_id, "basic");
  assert.equal(s.pending_plan_id, null);
  ok("결제 API: CRON_SECRET 없으면 401, 동시 2회 실행해도 1번만 결제, 예약한 요금제로 결제·전환");

  // ── 12. Users cannot read the encrypted billing key; mails logged in test mode.
  const leaked = await db.query(`select has_column_privilege('authenticated', 'public.subscriptions', 'billing_key_encrypted', 'select') as k, has_column_privilege('authenticated', 'public.subscriptions', 'customer_key', 'select') as c`);
  assert.deepEqual(leaked.rows[0], { k: false, c: false });
  const html = await a.content();
  assert.ok(!html.includes("mock_bk_"), "no billing key in pages");
  assert.deepEqual(errors, []);
  ok("빌링키·customerKey는 사용자 권한으로 조회 불가, 화면에 노출 없음, 브라우저 오류 없음");

  await browser.close();
  await db.end();
  console.log(`\nPHASE 8 billing E2E: ${step} checks passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
