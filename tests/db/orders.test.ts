import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: orders → stock (PHASE 5)", () => {
  let db: Client;
  let alice: string;
  let bob: string;
  let product: string;
  let item: string;
  let seq = 0;

  const stock = async (id = product) =>
    (await db.query<{ current_stock: number }>(`select current_stock from public.products where id = $1`, [id])).rows[0]
      .current_stock;

  const reasons = async (id = product) =>
    (
      await db.query<{ reason: string; quantity_delta: number }>(
        `select reason, quantity_delta from public.stock_movements where product_id = $1 order by created_at, reason`,
        [id],
      )
    ).rows.map((r) => `${r.reason}:${r.quantity_delta}`);

  /** Inserts an order with one line (as the sync engine would). */
  async function addLine(opts: { userId?: string; coupangItemId?: string | null; qty?: number; status?: string; orderedAt?: string }) {
    const userId = opts.userId ?? alice;
    const orderedAt = opts.orderedAt ?? new Date().toISOString();
    const order = await db.query<{ id: string }>(
      `insert into public.orders (user_id, data_source, external_order_id, ordered_at) values ($1, 'mock', $2, $3) returning id`,
      [userId, `O-${++seq}`, orderedAt],
    );
    const line = await db.query<{ id: string }>(
      `insert into public.order_items (user_id, order_id, coupang_item_id, external_line_id, vendor_item_id, quantity, status, ordered_at)
       values ($1, $2, $3, 'L1', 'MOCK-VI-1', $4, $5, $6) returning id`,
      [userId, order.rows[0].id, opts.coupangItemId === undefined ? item : opts.coupangItemId, opts.qty ?? 1, opts.status ?? "paid", orderedAt],
    );
    return line.rows[0].id;
  }

  const setStatus = (lineId: string, status: string) =>
    db.query(`update public.order_items set status = $1 where id = $2`, [status, lineId]);

  const reconcile = (userId = alice) =>
    as(db, "service_role", null, async () => (await db.query<{ n: number }>(`select public.reconcile_order_stock($1) as n`, [userId])).rows[0].n, true);

  beforeAll(async () => {
    const url = await resetDatabase();
    db = new Client({ connectionString: url });
    await db.connect();
    alice = await createUser(db, "alice@example.com");
    bob = await createUser(db, "bob@example.com");
  });

  beforeEach(async () => {
    await db.query(`delete from public.orders`);
    await db.query(`delete from public.coupang_items`);
    await db.query(`delete from public.products`);
    // Registered (opening stock counted) one hour ago.
    product = (
      await db.query<{ id: string }>(
        `insert into public.products (user_id, name, sku, current_stock, tracking_started_at)
         values ($1, '티셔츠', 'TS-1', 20, now() - interval '1 hour') returning id`,
        [alice],
      )
    ).rows[0].id;
    item = (
      await db.query<{ id: string }>(
        `insert into public.coupang_items (user_id, data_source, vendor_item_id, product_id) values ($1, 'mock', 'MOCK-VI-1', $2) returning id`,
        [alice, product],
      )
    ).rows[0].id;
  });

  // --- PHASE 7: partial cancels -------------------------------------------
  const setCanceled = (lineId: string, n: number) =>
    db.query(`update public.order_items set canceled_quantity = $1 where id = $2`, [n, lineId]);

  it("partial cancels give back only the newly canceled units, once each", async () => {
    const line = await addLine({ qty: 3 });
    await reconcile();
    expect(await stock()).toBe(17);
    await setCanceled(line, 1);
    expect(await reconcile()).toBe(1);
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(18);
    await setCanceled(line, 2);
    await reconcile();
    expect(await stock()).toBe(19);
    await setCanceled(line, 1); // a lower count later is ignored (never deducted again)
    await reconcile();
    expect(await stock()).toBe(19);
    await setCanceled(line, 3);
    await setStatus(line, "canceled");
    await reconcile();
    expect(await stock()).toBe(20);
    expect(await reasons()).toEqual(["initial:20", "sale:-3", "cancel:1", "cancel:1", "cancel:1"]);
  });

  it("a line partly canceled before it was applied: deducted, then the canceled part given back", async () => {
    const line = await addLine({ qty: 3 });
    await setCanceled(line, 1);
    await reconcile();
    expect(await stock()).toBe(18);
    expect(await reconcile()).toBe(0);
  });

  it("PHASE 5 full-cancel rows count as already given back", async () => {
    const line = await addLine({ qty: 2 });
    await reconcile();
    await db.query(`select public.stock_movement_internal($1, $2, 2, 'cancel', 'cancel:' || $3, $3::uuid)`, [alice, product, line]);
    await db.query(`update public.order_items set status = 'canceled', canceled_quantity = 2 where id = $1`, [line]);
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(20);
  });

  it("canceled units are not demand, and return restock skips them", async () => {
    const line = await addLine({ qty: 3 });
    await setCanceled(line, 1);
    await reconcile();
    const sales = await as(db, "authenticated", alice, () => db.query(`select units::int from public.product_sales_since(now() - interval '30 days')`));
    expect(sales.rows[0].units).toBe(2);
    await setStatus(line, "returned");
    const after = await as(db, "authenticated", alice, async () => (await db.query(`select public.confirm_return_restock($1) as s`, [line])).rows[0].s, true);
    expect(after).toBe(20); // 20 - 3 + 1 (cancel) + 2 (returned units)
  });

  it("canceled_quantity can never exceed the ordered quantity", async () => {
    const line = await addLine({ qty: 2 });
    await expect(setCanceled(line, 3)).rejects.toThrow(/order_items_canceled_quantity_check/);
  });

  afterAll(async () => {
    await db?.end();
  });

  it("deducts a paid line once, even when reconciled repeatedly", async () => {
    await addLine({ qty: 3 });
    expect(await reconcile()).toBe(1);
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(17);
    expect(await reasons()).toEqual(["initial:20", "sale:-3"]);
  });

  it("adds stock back once when a deducted line is canceled", async () => {
    const line = await addLine({ qty: 2 });
    await reconcile();
    await setStatus(line, "canceled");
    expect(await reconcile()).toBe(1);
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(20);
  });

  it("does nothing for a line that was canceled before it was ever seen", async () => {
    await addLine({ qty: 2, status: "canceled" });
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(20);
  });

  it("does not change stock for return requests or returns", async () => {
    const line = await addLine({ qty: 1 });
    await reconcile();
    await setStatus(line, "return_requested");
    await reconcile();
    await setStatus(line, "returned");
    await reconcile();
    expect(await stock()).toBe(19);
  });

  it("ignores orders placed before the product was registered (A안)", async () => {
    await addLine({ qty: 5, orderedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(20);
    // ...but they still count as sales for statistics.
    const { rows } = await as(db, "authenticated", alice, () =>
      db.query(`select units::int from public.product_sales_since(now() - interval '30 days')`),
    );
    expect(rows).toEqual([{ units: 5 }]);
  });

  it("stores lines of unlinked options without touching stock, and applies them once linked", async () => {
    await db.query(`update public.coupang_items set product_id = null where id = $1`, [item]);
    await addLine({ qty: 4 });
    expect(await reconcile()).toBe(0);
    expect(await stock()).toBe(20);

    // The user links the option and the app reconciles with the user's session.
    const n = await as(
      db,
      "authenticated",
      alice,
      async () => {
        await db.query(`update public.coupang_items set product_id = $1 where id = $2`, [product, item]);
        return (await db.query<{ n: number }>(`select public.reconcile_order_stock($1) as n`, [alice])).rows[0].n;
      },
      true,
    );
    expect(n).toBe(1);
    expect(await stock()).toBe(16);
  });

  it("restocks a return only when the seller confirms, and only once", async () => {
    const line = await addLine({ qty: 2 });
    await reconcile();
    await expect(
      as(db, "authenticated", alice, () => db.query(`select public.confirm_return_restock($1)`, [line])),
    ).rejects.toThrow(/NOT_RETURNED/);

    await setStatus(line, "returned");
    const first = await as(db, "authenticated", alice, async () => (await db.query(`select public.confirm_return_restock($1) as s`, [line])).rows[0].s, true);
    expect(first).toBe(20);
    const again = await as(db, "authenticated", alice, async () => (await db.query(`select public.confirm_return_restock($1) as s`, [line])).rows[0].s, true);
    expect(again).toBeNull();
    expect(await reasons()).toEqual(["initial:20", "sale:-2", "return_restock:2"]);
    expect(await stock()).toBe(20);
  });

  it("users cannot reconcile, restock or call the internal writer for someone else", async () => {
    const line = await addLine({ qty: 1, status: "returned" });
    await expect(
      as(db, "authenticated", bob, () => db.query(`select public.reconcile_order_stock($1)`, [alice])),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(
      as(db, "authenticated", bob, () => db.query(`select public.confirm_return_restock($1)`, [line])),
    ).rejects.toThrow(/ORDER_ITEM_NOT_FOUND/);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`select public.stock_movement_internal($1, $2, 100, 'sale', 'x')`, [alice, product]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.order_items set sale_applied = true`)),
    ).rejects.toThrow(/permission denied/);
  });

  it("sales statistics only include the caller's own rows and skip canceled/returned", async () => {
    await addLine({ qty: 2 });
    await addLine({ qty: 7, status: "canceled" });
    await addLine({ qty: 9, status: "returned" });
    await reconcile();
    const mine = await as(db, "authenticated", alice, () =>
      db.query(`select units::int from public.daily_sales_since(now() - interval '30 days')`),
    );
    expect(mine.rows).toEqual([{ units: 2 }]);
    const bobs = await as(db, "authenticated", bob, () =>
      db.query(`select * from public.daily_sales_since(now() - interval '30 days')`),
    );
    expect(bobs.rowCount).toBe(0);
  });
});

run("database: test data cleanup (PHASE 6)", () => {
  let db: Client;
  let alice: string;
  let bob: string;

  beforeAll(async () => {
    const url = await resetDatabase();
    db = new Client({ connectionString: url });
    await db.connect();
    alice = await createUser(db, "alice@example.com");
    bob = await createUser(db, "bob@example.com");
  });

  afterAll(async () => {
    await db?.end();
  });

  async function seed(userId: string, sku: string) {
    const product = (
      await db.query<{ id: string }>(
        `insert into public.products (user_id, name, sku, current_stock, tracking_started_at)
         values ($1, '상품', $2, 20, now() - interval '1 day') returning id`,
        [userId, sku],
      )
    ).rows[0].id;
    const item = (
      await db.query<{ id: string }>(
        `insert into public.coupang_items (user_id, data_source, vendor_item_id, product_id) values ($1, 'mock', 'V1', $2) returning id`,
        [userId, product],
      )
    ).rows[0].id;
    const order = (
      await db.query<{ id: string }>(
        `insert into public.orders (user_id, data_source, external_order_id, ordered_at) values ($1, 'mock', 'O1', now()) returning id`,
        [userId],
      )
    ).rows[0].id;
    for (const [line, qty, status] of [["L1", 3, "paid"], ["L2", 2, "paid"]] as const) {
      await db.query(
        `insert into public.order_items (user_id, order_id, coupang_item_id, external_line_id, vendor_item_id, quantity, status, ordered_at)
         values ($1, $2, $3, $4, 'V1', $5, $6, now())`,
        [userId, order, item, line, qty, status],
      );
    }
    await as(db, "service_role", null, () => db.query(`select public.reconcile_order_stock($1)`, [userId]), true);
    return product;
  }

  const stockOf = async (id: string) =>
    (await db.query<{ current_stock: number }>(`select current_stock from public.products where id = $1`, [id])).rows[0].current_stock;

  it("restores stock changed by test orders, keeps manual adjustments, deletes only own mock data", async () => {
    const product = await seed(alice, "A-1");
    const bobProduct = await seed(bob, "B-1");
    expect(await stockOf(product)).toBe(15); // 20 - 3 - 2

    // One order line canceled (added back) and a manual adjustment of +4.
    await db.query(`update public.order_items set status = 'canceled' where user_id = $1 and external_line_id = 'L2'`, [alice]);
    await as(db, "service_role", null, () => db.query(`select public.reconcile_order_stock($1)`, [alice]), true);
    await as(db, "authenticated", alice, () =>
      db.query(`select public.apply_stock_movement($1, $2, 4, 'manual_adjust', 'manual:x')`, [alice, product]), true);
    expect(await stockOf(product)).toBe(21); // 20 - 3 - 2 + 2 + 4

    const result = await as(db, "authenticated", alice, async () =>
      (await db.query(`select public.purge_test_data($1) as r`, [alice])).rows[0].r, true);
    expect(result).toEqual({ orders: 1, items: 1, products_restored: 1 });
    expect(await stockOf(product)).toBe(24); // test orders' net -3 reversed; manual +4 kept

    const ledger = await db.query(`select reason, quantity_delta from public.stock_movements where product_id = $1 order by created_at`, [product]);
    expect(ledger.rows.at(-1)).toEqual({ reason: "test_cleanup", quantity_delta: 3 });
    expect((await db.query(`select 1 from public.orders where user_id = $1`, [alice])).rowCount).toBe(0);

    // Bob's test data is untouched.
    expect(await stockOf(bobProduct)).toBe(15);
    expect((await db.query(`select 1 from public.coupang_items where user_id = $1`, [bob])).rowCount).toBe(1);
  });

  it("users cannot purge someone else's data", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`select public.purge_test_data($1)`, [bob])),
    ).rejects.toThrow(/FORBIDDEN/);
    await expect(as(db, "anon", null, () => db.query(`select public.purge_test_data($1)`, [bob]))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("auto sync settings are readable but not writable from the browser role", async () => {
    await db.query(`insert into public.integrations (user_id, vendor_id) values ($1, 'A1')`, [alice]);
    const { rows } = await as(db, "authenticated", alice, () =>
      db.query(`select auto_sync, auto_sync_failures, auto_sync_paused_at from public.integrations`),
    );
    expect(rows).toEqual([{ auto_sync: true, auto_sync_failures: 0, auto_sync_paused_at: null }]);
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.integrations set auto_sync = false`)),
    ).rejects.toThrow(/permission denied/);
  });
});
