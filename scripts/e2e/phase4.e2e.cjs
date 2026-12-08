// Dev/test only. End-to-end check of the Coupang (Mock) integration against a
// running app (BASE_URL) backed by scripts/local-stack, in COUPANG_MODE=mock.
// Usage: node scripts/e2e/phase4.e2e.cjs [screenshotDir]
const { chromium } = require("playwright");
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

const SHOTS = process.argv[2];
const stamp = Date.now();
let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2, "0")} ${msg}`);
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

const ACCESS = `test-access-${stamp}`;
const SECRET = `test-secret-${stamp}-do-not-leak`;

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

// After a form action finishes, React resets the form. Wait for that before typing again.
const waitFormReset = (page) =>
  page.waitForFunction(() => document.querySelector("input[name=accessKey]")?.value === "" && document.querySelector("input[name=secretKey]")?.value === "");

async function connect(page, vendorId, access = ACCESS, secret = SECRET) {
  await waitFormReset(page);
  await page.fill("input[name=vendorId]", vendorId);
  await page.fill("input[name=accessKey]", access);
  await page.fill("input[name=secretKey]", secret);
  await page.click("main form:has(input[name=vendorId]) button[type=submit]");
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const a = await ctx.newPage();
  const errors = [];
  const bodies = [];
  a.on("pageerror", (e) => errors.push(e.message));
  a.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // Record every response the browser receives, to prove the secret never comes back.
  a.on("response", async (r) => {
    try {
      bodies.push(await r.text());
    } catch {}
  });

  await signup(a, `seller-p4-${stamp}@example.com`, "피포상점");
  await a.waitForSelector("text=연결 안 됨");
  ok("dashboard shows Coupang status: 연결 안 됨");

  await a.goto(`${BASE}/integrations`);
  await a.waitForSelector("text=지금은 테스트(Mock) 모드입니다.");
  assert.equal(await a.isDisabled("main button:has-text('상품 불러오기')"), true);
  await shot(a, "p4-01-empty");
  ok("integrations page shows Mock banner; sync disabled before connecting");

  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await a.waitForSelector("text=Vendor ID를 입력해 주세요.");
  await connect(a, "A0001", "only-access", "");
  await a.waitForSelector("text=Access Key와 Secret Key를 함께 입력해 주세요.");
  ok("validation: vendor id required, keys must be entered together");

  await connect(a, "MOCK-AUTH-ERROR");
  await a.waitForSelector("main >> text=인증 오류");
  await a.waitForSelector("text=인증에 실패했습니다");
  ok("Mock auth error → status 인증 오류 with Korean message");

  await connect(a, "MOCK-API-ERROR");
  await a.waitForSelector("main >> text=API 오류");
  ok("Mock API error → status API 오류");

  // Keys left blank keep the saved keys; only the vendor id changes.
  await waitFormReset(a);
  await a.waitForFunction(() => document.querySelector("input[name=vendorId]")?.value === "MOCK-API-ERROR");
  await a.fill("input[name=vendorId]", "A00012345");
  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await afterConnect(a);
  await a.waitForSelector("main >> text=연결 성공");
  assert.equal(await a.inputValue("input[name=accessKey]"), "");
  assert.equal(await a.inputValue("input[name=secretKey]"), "");
  ok("reconnect with saved keys → 연결 성공; key inputs stay empty");

  await a.click("main button:has-text('연결 테스트')");
  await a.waitForSelector("text=쿠팡 연결에 성공했습니다.");
  ok("connection test with saved keys succeeds");

  await a.click("main button:has-text('상품 불러오기')");
  await a.waitForSelector("text=쿠팡 옵션 6개를 불러왔습니다.");
  await a.reload();
  await a.waitForSelector("text=전체 6개 · 미연결 6개");
  assert.equal(await a.locator("main tbody tr").count(), 6);
  assert.ok((await a.locator("main tbody >> text=테스트 데이터").count()) === 6);
  await shot(a, "p4-02-synced");
  ok("product sync loads 6 test options, all labelled 테스트 데이터, none auto-linked");

  // Create a product with the same name as an option: it must NOT auto-link.
  await a.goto(`${BASE}/products/new`);
  await a.fill("input[name=name]", "[테스트] 스테인리스 텀블러 500ml");
  await a.fill("input[name=sku]", "TB-SLV");
  await a.fill("input[name=optionName]", "실버");
  await a.fill("input[name=initialStock]", "30");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품을 등록했습니다.");
  const tumblerUrl = a.url();
  await a.goto(`${BASE}/integrations?link=unlinked`);
  await a.waitForSelector("text=전체 6개 · 미연결 6개");
  ok("same-name product is not linked automatically");

  // Link the 실버 option to that product explicitly.
  await a.click("main tr:has-text('MOCK-VI-2001') >> text=연결하기");
  await a.waitForURL(/\/integrations\/items\//);
  await a.fill("input[name=q]", "TB-SLV");
  await a.press("input[name=q]", "Enter");
  await a.waitForURL(/q=TB-SLV/);
  await a.click("main li:has-text('TB-SLV') button:has-text('이 상품과 연결')");
  await a.waitForSelector("text=쿠팡 옵션을 내 상품과 연결했습니다.");
  await a.waitForSelector("text=전체 6개 · 미연결 5개");
  ok("explicit link by vendorItemId to an existing product");

  await a.goto(tumblerUrl);
  await a.waitForSelector("text=MOCK-VI-2001");
  ok("product detail shows the linked Coupang option");

  // Create a new product from an option: prefilled and linked after saving.
  await a.goto(`${BASE}/integrations?link=unlinked`);
  await a.click("main tr:has-text('MOCK-VI-3001') >> text=연결하기");
  await a.waitForSelector("h1:has-text('쿠팡 옵션 연결')");
  await a.click("main >> text=새 상품으로 등록");
  await a.waitForSelector("text=의 정보로 채웠습니다");
  assert.equal(await a.inputValue("input[name=name]"), "[테스트] 무선 충전 패드");
  await a.fill("input[name=sku]", "CHG-PAD");
  await a.fill("input[name=initialStock]", "12");
  await a.click("main button[type=submit]");
  await a.waitForSelector("text=상품을 등록하고 쿠팡 옵션과 연결했습니다.");
  await a.waitForSelector("text=MOCK-VI-3001");
  ok("new product from a Coupang option is prefilled and linked");

  // Re-sync keeps links.
  await a.goto(`${BASE}/integrations`);
  await a.click("main button:has-text('상품 불러오기')");
  await a.waitForSelector("text=쿠팡 옵션 6개를 불러왔습니다. 아직 내 상품과 연결되지 않은 옵션이 4개 있습니다.");
  ok("re-sync keeps existing links (4 unlinked remain)");

  // Unlink.
  await a.goto(`${BASE}/integrations?link=linked`);
  await a.click("main tr:has-text('MOCK-VI-2001') >> text=연결 변경");
  await a.waitForSelector("h1:has-text('쿠팡 옵션 연결')");
  await a.click("main button:has-text('연결 해제')");
  await a.click("main form button:has-text('연결 해제')");
  await a.waitForURL(/notice=unlinked/);
  await a.waitForSelector("main >> text=미연결");
  ok("unlink an option");

  // Another seller sees nothing of this seller and cannot open the item page.
  const itemUrl = a.url();
  const ctxB = await browser.newContext();
  const b = await ctxB.newPage();
  await signup(b, `seller-p4b-${stamp}@example.com`, "비상점");
  assert.match(itemUrl, /\/integrations\/items\//, itemUrl);
  await b.goto(itemUrl);
  await b.waitForSelector("text=쿠팡 옵션을 찾을 수 없습니다");
  await b.goto(`${BASE}/integrations`);
  await b.waitForSelector("text=불러온 쿠팡 상품이 없습니다");
  await b.waitForSelector("main >> text=연결 안 됨");
  ok("another seller cannot see this seller's options or connection");

  // Disconnect clears saved keys.
  await a.goto(`${BASE}/integrations`);
  await a.click("main button:has-text('연결 해제')");
  await a.click("main form button:has-text('연결 해제')");
  await a.waitForSelector("text=쿠팡 연결을 해제했습니다.");
  await a.reload();
  await a.waitForSelector("main >> text=연결 안 됨");
  await waitFormReset(a);
  await a.fill("input[name=vendorId]", "A00012345");
  await a.click("main form:has(input[name=vendorId]) button[type=submit]");
  await a.waitForSelector("text=처음 연결할 때는 Access Key와 Secret Key를 모두 입력해 주세요.");
  await a.waitForSelector("text=전체 6개");
  ok("disconnect deletes keys (re-entry required); synced options remain");

  await a.goto(`${BASE}/dashboard`);
  await a.waitForSelector("text=테스트(Mock) 모드");
  ok("dashboard shows Coupang status card with Mock label");

  const leaked = bodies.filter((t) => t.includes(SECRET) || t.includes(ACCESS));
  assert.equal(leaked.length, 0, "secret or access key appeared in a response");
  ok(`no response sent to the browser contained the keys (${bodies.length} responses checked)`);

  assert.deepEqual(errors, []);
  ok("no browser console errors");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
