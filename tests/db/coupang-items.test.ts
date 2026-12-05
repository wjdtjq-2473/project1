import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, as, createUser, resetDatabase } from "./helpers";

const run = ADMIN_URL ? describe : describe.skip;

run("database: Coupang integration and option links (PHASE 4)", () => {
  let db: Client;
  let alice: string;
  let bob: string;
  let aliceProduct: string;
  let bobProduct: string;
  let aliceItem: string;
  let bobItem: string;

  // Same statement shape PostgREST uses for an upsert that lists these columns.
  const upsertItem = (userId: string, vendorItemId: string, itemName: string) =>
    db.query<{ id: string }>(
      `insert into public.coupang_items (user_id, data_source, seller_product_id, vendor_item_id, item_name, option_name, last_seen_at)
       values ($1, 'mock', 'SP-1', $2, $3, null, now())
       on conflict (user_id, data_source, vendor_item_id)
       do update set seller_product_id = excluded.seller_product_id, item_name = excluded.item_name,
                     option_name = excluded.option_name, last_seen_at = excluded.last_seen_at
       returning id`,
      [userId, vendorItemId, itemName],
    );

  beforeAll(async () => {
    const url = await resetDatabase();
    db = new Client({ connectionString: url });
    await db.connect();
    alice = await createUser(db, "alice@example.com");
    bob = await createUser(db, "bob@example.com");
    const p = `insert into public.products (user_id, name, sku) values ($1, $2, $3) returning id`;
    aliceProduct = (await db.query<{ id: string }>(p, [alice, "앨리스 상품", "A-1"])).rows[0].id;
    bobProduct = (await db.query<{ id: string }>(p, [bob, "밥 상품", "B-1"])).rows[0].id;
    aliceItem = (await upsertItem(alice, "MOCK-VI-1001", "테스트 상품")).rows[0].id;
    bobItem = (await upsertItem(bob, "MOCK-VI-1001", "테스트 상품")).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
  });

  it("the same vendorItemId may exist for different sellers", () => {
    expect(aliceItem).not.toBe(bobItem);
  });

  it("users cannot write integrations from the browser role", async () => {
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`insert into public.integrations (user_id, vendor_id) values ($1, 'X')`, [alice]),
      ),
    ).rejects.toThrow(/permission denied/);
    await db.query(`insert into public.integrations (user_id, vendor_id) values ($1, 'A1')`, [alice]);
    await expect(
      as(db, "authenticated", alice, () => db.query(`update public.integrations set status = 'connected'`)),
    ).rejects.toThrow(/permission denied/);
  });

  it("the server role can save encrypted keys and status", async () => {
    await as(db, "service_role", null, () =>
      db.query(
        `update public.integrations set access_key_encrypted = 'v1.a.b.c', secret_key_encrypted = 'v1.d.e.f',
           encryption_key_version = 1, status = 'connected' where user_id = $1`,
        [alice],
      ),
    );
  });

  it("a user can link their option to their own product", async () => {
    const r = await as(db, "authenticated", alice, () =>
      db.query(`update public.coupang_items set product_id = $1 where id = $2`, [aliceProduct, aliceItem]),
    );
    expect(r.rowCount).toBe(1);
  });

  it("a user cannot link their option to another user's product", async () => {
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`update public.coupang_items set product_id = $1 where id = $2`, [bobProduct, aliceItem]),
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("a user cannot touch another user's option", async () => {
    const r = await as(db, "authenticated", alice, () =>
      db.query(`update public.coupang_items set product_id = $1 where id = $2`, [aliceProduct, bobItem]),
    );
    expect(r.rowCount).toBe(0);
  });

  it("users cannot change synced option data, only the link", async () => {
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`update public.coupang_items set vendor_item_id = 'HACK' where id = $1`, [aliceItem]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      as(db, "authenticated", alice, () =>
        db.query(`insert into public.coupang_items (user_id, data_source, vendor_item_id) values ($1, 'mock', 'X')`, [alice]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("a re-sync updates option data but keeps the existing link", async () => {
    await db.query(`update public.coupang_items set product_id = $1 where id = $2`, [aliceProduct, aliceItem]);
    const again = await upsertItem(alice, "MOCK-VI-1001", "이름이 바뀐 상품");
    expect(again.rows[0].id).toBe(aliceItem);
    const { rows } = await db.query(`select product_id, item_name from public.coupang_items where id = $1`, [aliceItem]);
    expect(rows[0]).toEqual({ product_id: aliceProduct, item_name: "이름이 바뀐 상품" });
  });

  it("deleting a product unlinks its options instead of deleting them", async () => {
    await db.query(`delete from public.products where id = $1`, [aliceProduct]);
    const { rows } = await db.query(`select product_id from public.coupang_items where id = $1`, [aliceItem]);
    expect(rows).toEqual([{ product_id: null }]);
  });
});
