import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: sales spike alert (PHASE 9)", () => {
  let db: Client;
  let alice: string;
  let bob: string;
  let p1: string;
  let p2: string;
  let bobProduct: string;

  const mark = (ids: string[], userId = alice) =>
    as(
      db,
      "service_role",
      null,
      async () =>
        (
          await db.query<{ product_id: string }>(
            `select * from public.mark_sales_spikes($1, $2::uuid[])`,
            [userId, ids],
          )
        ).rows
          .map((r) => r.product_id)
          .sort(),
      true,
    );
  const stored = async () =>
    (
      await db.query<{ product_id: string }>(
        `select product_id from public.sales_spike_state`,
      )
    ).rows
      .map((r) => r.product_id)
      .sort();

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
    await db.query(`delete from public.sales_spike_state`);
    await db.query(`delete from public.notification_settings`);
    await db.query(`delete from public.products`);
    const add = async (userId: string, sku: string) =>
      (
        await db.query<{ id: string }>(
          `insert into public.products (user_id, name, sku) values ($1, '상품', $2) returning id`,
          [userId, sku],
        )
      ).rows[0].id;
    p1 = await add(alice, "A-1");
    p2 = await add(alice, "A-2");
    bobProduct = await add(bob, "B-1");
  });

  it("returns only products that just started spiking, once", async () => {
    expect(await mark([p1, p2])).toEqual([p1, p2].sort());
    expect(await mark([p1, p2])).toEqual([]);
    expect(await stored()).toEqual([p1, p2].sort());
  });

  it("a product that calms down is cleared, so the next spike alerts again", async () => {
    await mark([p1, p2]);
    expect(await mark([p2])).toEqual([]);
    expect(await stored()).toEqual([p2]);
    expect(await mark([p1, p2])).toEqual([p1]);
    expect(await mark([])).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  it("ignores another user's products and leaves their state alone", async () => {
    await mark([bobProduct], bob);
    expect(await mark([bobProduct, p1])).toEqual([p1]);
    expect(await mark([])).toEqual([]);
    // Alice's empty list must not clear Bob's state.
    expect(await stored()).toEqual([bobProduct]);
  });

  it("only the server may call mark_sales_spikes or write the state", async () => {
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`select * from public.mark_sales_spikes($1, '{}')`, [alice]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(
          `insert into public.sales_spike_state (product_id, user_id) values ($1, $2)`,
          [p1, alice],
        ),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "anon", null, () =>
        db.query(`select * from public.sales_spike_state`),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("state: each user reads only their own rows", async () => {
    await mark([p1]);
    await mark([bobProduct], bob);
    const seen = async (u: string) =>
      as(db, "authenticated", u, async () =>
        (
          await db.query<{ product_id: string }>(
            `select product_id from public.sales_spike_state`,
          )
        ).rows.map((r) => r.product_id),
      );
    expect(await seen(alice)).toEqual([p1]);
    expect(await seen(bob)).toEqual([bobProduct]);
  });

  it("settings: notify_spike defaults on and the user can turn it off", async () => {
    await as(
      db,
      "authenticated",
      alice,
      () =>
        db.query(
          `insert into public.notification_settings (user_id) values ($1)`,
          [alice],
        ),
      true,
    );
    const read = async () =>
      (
        await db.query<{ notify_spike: boolean }>(
          `select notify_spike from public.notification_settings where user_id = $1`,
          [alice],
        )
      ).rows[0].notify_spike;
    expect(await read()).toBe(true);
    const n = await as(
      db,
      "authenticated",
      alice,
      async () =>
        (
          await db.query(
            `update public.notification_settings set notify_spike = false where user_id = $1`,
            [alice],
          )
        ).rowCount,
      true,
    );
    expect(n).toBe(1);
    expect(await read()).toBe(false);
  });

  it("e-mail log accepts the sales_spike kind", async () => {
    await db.query(
      `insert into public.email_logs (user_id, kind, mode, to_email, subject, body_text) values ($1, 'sales_spike', 'mock', 'a@b.kr', 's', 't')`,
      [alice],
    );
    await expect(
      db.query(
        `insert into public.email_logs (user_id, kind, mode, to_email, subject, body_text) values ($1, 'other', 'mock', 'a@b.kr', 's', 't')`,
        [alice],
      ),
    ).rejects.toThrow(/check constraint/);
  });
});
