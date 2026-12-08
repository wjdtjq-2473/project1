import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: subscription billing (PHASE 8-2)", () => {
  let db: Client;
  let alice: string;
  let bob: string;
  const due = "2027-01-31T01:00:00Z";

  const pay = (userId: string, orderId: string, attempt: number, status = "pending") =>
    db.query(
      `insert into public.payments (user_id, order_id, plan_id, amount, mode, status, due_at, attempt) values ($1, $2, 'basic', 9900, 'mock', $3, $4, $5)`,
      [userId, orderId, status, due, attempt],
    );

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
    await db.query(`delete from public.payments`);
    await db.query(`delete from public.products`);
    await db.query(`update public.subscriptions set status = 'trialing'`);
    await db.query(`update public.subscriptions set billing_key_encrypted = 'v1.secret', customer_key = 'ck_' || replace(user_id::text, '-', '')`);
  });

  it("new sign-ups start the 30-day trial without a card (8-3)", async () => {
    const carol = await createUser(db, "carol@example.com");
    const r = await db.query(
      `select status, billing_key_encrypted, round(extract(epoch from trial_ends_at - now()) / 86400) as days from public.subscriptions where user_id = $1`,
      [carol],
    );
    expect(r.rows[0]).toEqual({ status: "trialing", billing_key_encrypted: null, days: "30" });
  });

  it("users cannot read the billing key or customer key, but can read their status", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`select billing_key_encrypted from public.subscriptions`)),
    ).rejects.toThrow(/permission denied/);
    await expect(as(db, "authenticated", alice, () => db.query(`select customer_key from public.subscriptions`))).rejects.toThrow(
      /permission denied/,
    );
    const own = await as(db, "authenticated", alice, () => db.query(`select user_id, status, card_number_masked from public.subscriptions`));
    expect(own.rows).toEqual([{ user_id: alice, status: "trialing", card_number_masked: null }]);
  });

  it("users cannot change their own subscription", async () => {
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.subscriptions set status = 'active' where user_id = $1`, [alice])),
    ).rejects.toThrow(/permission denied/);
  });

  it("payments: users see only their own and cannot write", async () => {
    await pay(alice, "SP-alice-1", 1, "paid");
    await pay(bob, "SP-bob-1", 1, "paid");
    const seen = await as(db, "authenticated", alice, () => db.query(`select order_id from public.payments`));
    expect(seen.rows).toEqual([{ order_id: "SP-alice-1" }]);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`insert into public.payments (user_id, order_id, plan_id, amount, mode, due_at, attempt) values ($1, 'SP-x-123', 'basic', 1, 'mock', now(), 1)`, [alice]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(as(db, "authenticated", alice, () => db.query(`update public.payments set status = 'paid'`))).rejects.toThrow(/permission denied/);
  });

  it("at most one in-progress or paid payment per due date (no double charge)", async () => {
    await pay(alice, "SP-alice-a1", 1, "pending");
    await expect(pay(alice, "SP-alice-a2", 2, "pending")).rejects.toThrow(/payments_one_live_per_due_idx/);
    await db.query(`update public.payments set status = 'paid' where order_id = 'SP-alice-a1'`);
    await expect(pay(alice, "SP-alice-a2", 2, "pending")).rejects.toThrow(/payments_one_live_per_due_idx/);
  });

  it("failed attempts can be retried; the same attempt or order id cannot be reused", async () => {
    await pay(alice, "SP-alice-r1", 1, "failed");
    await pay(alice, "SP-alice-r2", 2, "failed");
    await pay(alice, "SP-alice-r3", 3, "pending");
    await expect(pay(alice, "SP-alice-r9", 3, "failed")).rejects.toThrow(/duplicate key/);
    await expect(pay(bob, "SP-alice-r1", 1, "failed")).rejects.toThrow(/duplicate key/);
  });

  it("order ids follow the Toss format", async () => {
    await expect(pay(alice, "bad id!", 1)).rejects.toThrow(/check constraint/);
    await expect(pay(alice, "SP-1", 1)).rejects.toThrow(/check constraint/);
  });

  it("read-only and card-less accounts cannot change data with their own login", async () => {
    const product = (await db.query<{ id: string }>(`insert into public.products (user_id, name, sku, current_stock) values ($1, '상품', 'RO-0', 5) returning id`, [alice])).rows[0].id;
    const insert = () => db.query(`insert into public.products (user_id, name, sku) values ($1, '상품', 'RO-1')`, [alice]);

    for (const status of ["expired", "canceled", "incomplete"]) {
      await db.query(`update public.subscriptions set status = $2 where user_id = $1`, [alice, status]);
      await expect(as(db, "authenticated", alice, insert)).rejects.toThrow(/SUBSCRIPTION_READ_ONLY/);
      await expect(as(db, "authenticated", alice, () => db.query(`update public.products set name = 'x' where id = $1`, [product]))).rejects.toThrow(
        /SUBSCRIPTION_READ_ONLY/,
      );
      await expect(as(db, "authenticated", alice, () => db.query(`delete from public.products where id = $1`, [product]))).rejects.toThrow(
        /SUBSCRIPTION_READ_ONLY/,
      );
      // Stock functions go through the same products row.
      await expect(
        as(db, "authenticated", alice, () => db.query(`select public.set_stock_level($1, 1, 'manual_adjust', 'x')`, [product])),
      ).rejects.toThrow(/SUBSCRIPTION_READ_ONLY/);
      // Viewing still works.
      const seen = await as(db, "authenticated", alice, () => db.query(`select id from public.products`));
      expect(seen.rows).toEqual([{ id: product }]);
    }

    // The server (service_role) is not blocked, and full-access statuses can write.
    await as(db, "service_role", null, () => db.query(`update public.products set name = 'server' where id = $1`, [product]));
    for (const status of ["trialing", "active", "past_due"]) {
      await db.query(`update public.subscriptions set status = $2 where user_id = $1`, [alice, status]);
      await as(db, "authenticated", alice, insert);
    }
  });

  it("users hold only read privileges on billing and mail tables", async () => {
    const r = await db.query(`
      select t, has_table_privilege('authenticated', t, 'insert') i, has_table_privilege('authenticated', t, 'update') u,
             has_table_privilege('authenticated', t, 'delete') d, has_table_privilege('authenticated', t, 'select') s
        from unnest(array['public.payments', 'public.email_logs', 'public.stock_alert_state']) t`);
    for (const row of r.rows) expect(row).toMatchObject({ i: false, u: false, d: false, s: true });
  });
});
