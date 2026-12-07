import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: low-stock e-mail alerts (PHASE 7.5)", () => {
  let db: Client;
  let alice: string;
  let bob: string;
  let p1: string;
  let p2: string;
  let bobProduct: string;

  const escalate = (levels: { product_id: string; level: string }[], userId = alice) =>
    as(
      db,
      "service_role",
      null,
      async () =>
        (
          await db.query<{ product_id: string; level: string }>(`select * from public.escalate_stock_alerts($1, $2::jsonb) order by level`, [
            userId,
            JSON.stringify(levels),
          ])
        ).rows,
      true,
    );

  const stored = async () =>
    (await db.query<{ product_id: string; level: string }>(`select product_id, level from public.stock_alert_state order by level`)).rows;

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

  beforeEach(async () => {
    await db.query(`delete from public.stock_alert_state`);
    await db.query(`delete from public.email_logs`);
    await db.query(`delete from public.notification_settings`);
    await db.query(`delete from public.products`);
    const add = async (userId: string, sku: string) =>
      (await db.query<{ id: string }>(`insert into public.products (user_id, name, sku, current_stock) values ($1, '상품', $2, 10) returning id`, [userId, sku]))
        .rows[0].id;
    p1 = await add(alice, "A-1");
    p2 = await add(alice, "A-2");
    bobProduct = await add(bob, "B-1");
  });

  it("returns only products that got worse, once", async () => {
    const first = await escalate([
      { product_id: p1, level: "stockout" },
      { product_id: p2, level: "reorder" },
    ]);
    expect(first).toEqual([
      { product_id: p2, level: "reorder" },
      { product_id: p1, level: "stockout" },
    ]);
    // Same levels again: nothing new.
    expect(await escalate([{ product_id: p1, level: "stockout" }, { product_id: p2, level: "reorder" }])).toEqual([]);
  });

  it("reorder → stockout alerts again; stockout → reorder does not", async () => {
    await escalate([{ product_id: p1, level: "reorder" }]);
    expect(await escalate([{ product_id: p1, level: "stockout" }])).toEqual([{ product_id: p1, level: "stockout" }]);
    expect(await escalate([{ product_id: p1, level: "reorder" }])).toEqual([]);
    expect(await stored()).toEqual([{ product_id: p1, level: "reorder" }]);
  });

  it("back to normal resets, so the next drop alerts again", async () => {
    await escalate([{ product_id: p1, level: "stockout" }]);
    expect(await escalate([{ product_id: p1, level: "none" }])).toEqual([]);
    expect(await stored()).toEqual([]);
    expect(await escalate([{ product_id: p1, level: "stockout" }])).toEqual([{ product_id: p1, level: "stockout" }]);
  });

  it("ignores another user's products and unknown levels", async () => {
    expect(
      await escalate([
        { product_id: bobProduct, level: "stockout" },
        { product_id: p1, level: "panic" },
      ]),
    ).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("only the server may call escalate_stock_alerts", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`select * from public.escalate_stock_alerts($1, '[]'::jsonb)`, [alice])),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", alice, () => db.query(`select * from public.product_sales_for_user($1, now())`, [alice])),
    ).rejects.toThrow(/permission denied/);
  });

  it("settings: a user reads and writes only their own row", async () => {
    await as(
      db,
      "authenticated",
      alice,
      () =>
        db.query(
          `insert into public.notification_settings (user_id, email_enabled, notify_stockout, notify_reorder, recipient_email)
           values ($1, true, true, false, 'me@shop.kr')`,
          [alice],
        ),
      true,
    );
    // Bob cannot create a row for Alice.
    await expect(
      as(db, "authenticated", bob, () => db.query(`insert into public.notification_settings (user_id) values ($1)`, [alice])),
    ).rejects.toThrow(/row-level security/);
    // Bob sees nothing and changes nothing.
    const seen = await as(db, "authenticated", bob, async () => (await db.query(`select * from public.notification_settings`)).rows);
    expect(seen).toEqual([]);
    const upd = await as(db, "authenticated", bob, async () =>
      (await db.query(`update public.notification_settings set email_enabled = false where user_id = $1`, [alice])).rowCount,
    );
    expect(upd).toBe(0);
    // Alice can update her own; the recipient must look like an e-mail.
    const mine = await as(db, "authenticated", alice, async () =>
      (await db.query(`update public.notification_settings set notify_reorder = true where user_id = $1`, [alice])).rowCount,
    );
    expect(mine).toBe(1);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`update public.notification_settings set recipient_email = 'nope' where user_id = $1`, [alice]),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("alert state and e-mail logs: read own only, never written from the browser", async () => {
    await escalate([{ product_id: p1, level: "stockout" }]);
    await escalate([{ product_id: bobProduct, level: "stockout" }], bob);
    await db.query(
      `insert into public.email_logs (user_id, kind, mode, to_email, subject, body_text) values ($1, 'test', 'mock', 'a@b.c', 's', 't'), ($2, 'test', 'mock', 'b@b.c', 's', 't')`,
      [alice, bob],
    );
    const view = await as(db, "authenticated", alice, async () => ({
      state: (await db.query<{ user_id: string }>(`select user_id from public.stock_alert_state`)).rows,
      logs: (await db.query<{ user_id: string }>(`select user_id from public.email_logs`)).rows,
    }));
    expect(view.state).toEqual([{ user_id: alice }]);
    expect(view.logs).toEqual([{ user_id: alice }]);

    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`insert into public.email_logs (user_id, kind, mode, to_email, subject, body_text) values ($1, 'test', 'mock', 'x@y.z', 's', 't')`, [alice]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", alice, () => db.query(`delete from public.stock_alert_state where user_id = $1`, [alice])),
    ).rejects.toThrow(/permission denied/);
  });

  it("product_sales_for_user counts one user's sold units minus cancels", async () => {
    const order = await db.query<{ id: string }>(
      `insert into public.orders (user_id, data_source, external_order_id, ordered_at) values ($1, 'mock', 'O-1', now()) returning id`,
      [alice],
    );
    await db.query(
      `insert into public.order_items (user_id, order_id, external_line_id, vendor_item_id, product_id, quantity, canceled_quantity, status, ordered_at)
       values ($1, $2, 'L1', 'V1', $3, 5, 2, 'paid', now()), ($1, $2, 'L2', 'V1', $3, 4, 0, 'returned', now())`,
      [alice, order.rows[0].id, p1],
    );
    const rows = await as(db, "service_role", null, async () =>
      (await db.query<{ product_id: string; units: string }>(`select * from public.product_sales_for_user($1, now() - interval '1 day')`, [alice])).rows,
    );
    expect(rows).toEqual([{ product_id: p1, units: "3" }]);
    const bobRows = await as(db, "service_role", null, async () =>
      (await db.query(`select * from public.product_sales_for_user($1, now() - interval '1 day')`, [bob])).rows,
    );
    expect(bobRows).toEqual([]);
  });

  it("deleting a product removes its alert state", async () => {
    await escalate([{ product_id: p1, level: "stockout" }]);
    await db.query(`delete from public.products where id = $1`, [p1]);
    expect(await stored()).toEqual([]);
  });
});
