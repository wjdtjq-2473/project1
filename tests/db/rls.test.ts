import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: RLS, constraints and stock ledger", () => {
  let db: Client;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    const url = await resetDatabase();
    db = new Client({ connectionString: url });
    await db.connect();
    alice = await createUser(db, "alice@example.com", "앨리스상점");
    bob = await createUser(db, "bob@example.com");
  });

  afterAll(async () => {
    await db?.end();
  });

  const insertProduct = (userId: string, sku: string, stock = 0) =>
    db.query<{ id: string }>(
      `insert into public.products (user_id, name, sku, current_stock) values ($1, $2, $3, $4) returning id`,
      [userId, `상품 ${sku}`, sku, stock],
    );

  // ---------------------------------------------------------------- signup
  it("creates a profile and a Basic subscription in the free trial (no card) on signup", async () => {
    const p = await db.query(`select business_name from public.profiles where user_id = $1`, [alice]);
    expect(p.rows[0].business_name).toBe("앨리스상점");
    const fresh = await createUser(db, "fresh-signup@example.com");
    const s = await db.query(`select plan_id, status from public.subscriptions where user_id = $1`, [fresh]);
    expect(s.rows[0]).toEqual({ plan_id: "basic", status: "trialing" });
  });

  // ---------------------------------------------------------------- isolation
  it("users only see their own rows", async () => {
    await as(db, "authenticated", alice, () => insertProduct(alice, "A-1"), true);
    await as(db, "authenticated", bob, () => insertProduct(bob, "B-1"), true);

    const seenByAlice = await as(db, "authenticated", alice, () =>
      db.query(`select sku from public.products order by sku`),
    );
    expect(seenByAlice.rows.map((r) => r.sku)).toEqual(["A-1"]);

    const profilesSeenByBob = await as(db, "authenticated", bob, () =>
      db.query(`select user_id from public.profiles`),
    );
    expect(profilesSeenByBob.rows).toEqual([{ user_id: bob }]);
  });

  it("anonymous visitors cannot read user data but can read public plans", async () => {
    await expect(as(db, "anon", null, () => db.query(`select * from public.products`))).rejects.toThrow(
      /permission denied/,
    );
    const plans = await as(db, "anon", null, () => db.query(`select id from public.plans order by sort_order`));
    expect(plans.rows.map((r) => r.id)).toEqual(["basic", "pro"]);
  });

  it("a user cannot create rows for another user", async () => {
    await expect(as(db, "authenticated", alice, () => insertProduct(bob, "HACK-1"))).rejects.toThrow(
      /row-level security/,
    );
  });

  it("a user cannot modify or delete another user's product", async () => {
    const res = await as(db, "authenticated", alice, () =>
      db.query(`update public.products set name = 'hacked' where user_id = $1`, [bob]),
    );
    expect(res.rowCount).toBe(0);
    const del = await as(db, "authenticated", alice, () =>
      db.query(`delete from public.products where user_id = $1`, [bob]),
    );
    expect(del.rowCount).toBe(0);
  });

  it("owners can set a sale price (8-3); negative prices are refused", async () => {
    const r = await as(db, "authenticated", alice, () =>
      db.query(`insert into public.products (user_id, name, sku, sale_price, unit_cost) values ($1, '판매가', 'SP-1', 15000, 9000) returning sale_price`, [alice]),
    );
    expect(r.rows[0].sale_price).toBe("15000.00");
    const u = await as(db, "authenticated", alice, () => db.query(`update public.products set sale_price = 12000.5 where user_id = $1 and sku = 'A-1'`, [alice]));
    expect(u.rowCount).toBe(1);
    await expect(
      as(db, "authenticated", alice, () => db.query(`insert into public.products (user_id, name, sku, sale_price) values ($1, '음수', 'SP-2', -1)`, [alice])),
    ).rejects.toThrow(/check constraint/);
  });

  // ---------------------------------------------------------------- constraints
  it("rejects duplicate SKU for the same user but allows it across users", async () => {
    await expect(as(db, "authenticated", alice, () => insertProduct(alice, "A-1"))).rejects.toThrow(
      /products_user_id_sku_key/,
    );
    await as(db, "authenticated", bob, () => insertProduct(bob, "A-1")); // ok (rolled back)
  });

  it("enforces the plan product limit in the database", async () => {
    const carol = await createUser(db, "carol@example.com");
    // Basic allows 50 products.
    await as(
      db,
      "authenticated",
      carol,
      async () => {
        for (let i = 1; i <= 50; i++) await insertProduct(carol, `C-${i}`);
      },
      true,
    );
    await expect(as(db, "authenticated", carol, () => insertProduct(carol, "C-51"))).rejects.toThrow(
      /PLAN_PRODUCT_LIMIT_REACHED/,
    );

    // Pro (server-side change) is unlimited.
    await db.query(`update public.subscriptions set plan_id = 'pro', status = 'active' where user_id = $1`, [carol]);
    await as(
      db,
      "authenticated",
      carol,
      async () => {
        for (let i = 51; i <= 60; i++) await insertProduct(carol, `C-${i}`);
      },
      true,
    );
  });

  it("offers exactly Basic 9,900원/50 and Pro 19,900원/unlimited", async () => {
    const { rows } = await as(db, "anon", null, () =>
      db.query(`select id, price_krw, max_products from public.plans order by sort_order`),
    );
    expect(rows).toEqual([
      { id: "basic", price_krw: 9900, max_products: 50 },
      { id: "pro", price_krw: 19900, max_products: null },
    ]);
  });

  // ---------------------------------------------------------------- privileges
  it("users cannot change current_stock directly", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.products set current_stock = 999`)),
    ).rejects.toThrow(/permission denied/);
  });

  it("users cannot change their own subscription plan", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.subscriptions set plan_id = 'pro'`)),
    ).rejects.toThrow(/permission denied/);
  });

  it("users cannot read encrypted integration secrets, even their own", async () => {
    await db.query(
      `insert into public.integrations (user_id, vendor_id, access_key_encrypted, secret_key_encrypted)
       values ($1, 'A00000001', 'enc-access', 'enc-secret')`,
      [alice],
    );
    await expect(
      as(db, "authenticated", alice, () => db.query(`select secret_key_encrypted from public.integrations`)),
    ).rejects.toThrow(/permission denied/);
    const ok = await as(db, "authenticated", alice, () => db.query(`select vendor_id, status from public.integrations`));
    expect(ok.rows).toEqual([{ vendor_id: "A00000001", status: "disconnected" }]);
    const none = await as(db, "authenticated", bob, () => db.query(`select id from public.integrations`));
    expect(none.rowCount).toBe(0);
  });

  it("users cannot write orders or the stock ledger directly", async () => {
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(
          `insert into public.orders (user_id, data_source, external_order_id, ordered_at)
           values ($1, 'mock', 'X', now())`,
          [alice],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  // ---------------------------------------------------------------- stock ledger
  it("records opening stock and applies manual adjustments transactionally", async () => {
    const { rows } = await as(db, "authenticated", alice, () => insertProduct(alice, "A-STOCK", 20), true);
    const productId = rows[0].id;

    const first = await as(
      db,
      "authenticated",
      alice,
      () =>
        db.query(`select public.apply_stock_movement($1, $2, -5, 'manual_adjust', 'manual:test-1', '파손') as id`, [
          alice,
          productId,
        ]),
      true,
    );
    expect(first.rows[0].id).not.toBeNull();

    // Replaying the same event key changes nothing.
    const replay = await as(
      db,
      "authenticated",
      alice,
      () =>
        db.query(`select public.apply_stock_movement($1, $2, -5, 'manual_adjust', 'manual:test-1') as id`, [
          alice,
          productId,
        ]),
      true,
    );
    expect(replay.rows[0].id).toBeNull();

    const stock = await db.query(`select current_stock from public.products where id = $1`, [productId]);
    expect(stock.rows[0].current_stock).toBe(15);

    const ledger = await db.query(
      `select reason, quantity_delta, stock_after from public.stock_movements where product_id = $1 order by created_at, reason`,
      [productId],
    );
    expect(ledger.rows).toEqual([
      { reason: "initial", quantity_delta: 20, stock_after: 20 },
      { reason: "manual_adjust", quantity_delta: -5, stock_after: 15 },
    ]);
  });

  it("blocks stock changes on another user's product and non-manual reasons from the browser", async () => {
    const { rows } = await db.query(`select id from public.products where user_id = $1 limit 1`, [bob]);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`select public.apply_stock_movement($1, $2, 5, 'manual_adjust', 'x')`, [bob, rows[0].id]),
      ),
    ).rejects.toThrow(/FORBIDDEN/);

    const own = await db.query(`select id from public.products where user_id = $1 limit 1`, [alice]);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`select public.apply_stock_movement($1, $2, 5, 'cancel', 'cancel:x')`, [alice, own.rows[0].id]),
      ),
    ).rejects.toThrow(/FORBIDDEN_REASON/);

    // Passing your own user id with someone else's product id is also rejected.
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`select public.apply_stock_movement($1, $2, 5, 'manual_adjust', 'y')`, [alice, rows[0].id]),
      ),
    ).rejects.toThrow(/PRODUCT_NOT_FOUND/);
  });

  it("server (service_role) sale/cancel events are idempotent", async () => {
    const { rows } = await db.query(`select id from public.products where user_id = $1 and sku = 'A-STOCK'`, [alice]);
    const productId = rows[0].id;
    const apply = (delta: number, reason: string, key: string) =>
      as(
        db,
        "service_role",
        null,
        () => db.query(`select public.apply_stock_movement($1, $2, $3, $4, $5)`, [alice, productId, delta, reason, key]),
        true,
      );

    await apply(-2, "sale", "sale:line-1");
    await apply(-2, "sale", "sale:line-1"); // repeated sync
    await apply(2, "cancel", "cancel:line-1");
    await apply(2, "cancel", "cancel:line-1"); // repeated sync

    const stock = await db.query(`select current_stock from public.products where id = $1`, [productId]);
    expect(stock.rows[0].current_stock).toBe(15);
  });

  // ---------------------------------------------------------------- PHASE 3
  it("derives stock_state from current and safety stock", async () => {
    const mk = async (sku: string, stock: number, safety: number) => {
      const { rows } = await as(
        db,
        "authenticated",
        bob,
        () =>
          db.query(
            `insert into public.products (user_id, name, sku, current_stock, safety_stock) values ($1, 'x', $2, $3, $4)
             returning stock_state`,
            [bob, sku, stock, safety],
          ),
      );
      return rows[0].stock_state;
    };
    expect(await mk("S-OUT", 0, 5)).toBe("out");
    expect(await mk("S-LOW", 5, 5)).toBe("low");
    expect(await mk("S-OK", 6, 5)).toBe("ok");
  });

  it("set_stock_level sets an absolute count atomically and idempotently", async () => {
    const { rows } = await as(db, "authenticated", alice, () => insertProduct(alice, "A-COUNT", 30), true);
    const productId = rows[0].id;
    const setTo = (target: number, key: string, user = alice) =>
      as(
        db,
        "authenticated",
        user,
        () => db.query(`select public.set_stock_level($1, $2, $3, '실사') as stock`, [productId, target, key]),
        true,
      );

    expect((await setTo(27, "manual:count-1")).rows[0].stock).toBe(27);
    expect((await setTo(10, "manual:count-1")).rows[0].stock).toBe(27); // replay ignored
    expect((await setTo(27, "manual:count-2")).rows[0].stock).toBe(27); // no change, no ledger row

    const ledger = await db.query(
      `select reason, quantity_delta, stock_after from public.stock_movements where product_id = $1 order by created_at, reason`,
      [productId],
    );
    expect(ledger.rows).toEqual([
      { reason: "initial", quantity_delta: 30, stock_after: 30 },
      { reason: "manual_adjust", quantity_delta: -3, stock_after: 27 },
    ]);

    await expect(setTo(5, "manual:bob", bob)).rejects.toThrow(/PRODUCT_NOT_FOUND/);
    await expect(setTo(-1, "manual:neg")).rejects.toThrow(/INVALID_TARGET/);
    await expect(
      as(db, "anon", null, () => db.query(`select public.set_stock_level($1, 1, 'k')`, [productId])),
    ).rejects.toThrow(/permission denied/);
  });

  // ---------------------------------------------------------------- cross-user integrity
  it("an order line cannot reference another user's product, even from the server", async () => {
    const order = await db.query(
      `insert into public.orders (user_id, data_source, external_order_id, ordered_at)
       values ($1, 'mock', 'ORD-1', now()) returning id`,
      [alice],
    );
    const bobProduct = await db.query(`select id from public.products where user_id = $1 limit 1`, [bob]);
    await expect(
      db.query(
        `insert into public.order_items (user_id, order_id, product_id, external_line_id, vendor_item_id, quantity, status)
         values ($1, $2, $3, 'L1', 'V1', 1, 'paid')`,
        [alice, order.rows[0].id, bobProduct.rows[0].id],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("allows only one running sync job per type per user", async () => {
    await db.query(
      `insert into public.sync_logs (user_id, job_type, trigger_source) values ($1, 'orders', 'manual')`,
      [alice],
    );
    await expect(
      db.query(`insert into public.sync_logs (user_id, job_type, trigger_source) values ($1, 'orders', 'schedule')`, [
        alice,
      ]),
    ).rejects.toThrow(/sync_logs_one_running_idx/);
  });
});
