import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

/**
 * DB tests run against a throwaway PostgreSQL database.
 * Set TEST_DATABASE_ADMIN_URL (a server where we may create/drop databases),
 * e.g. postgres://postgres@127.0.0.1:54329/postgres
 */
export const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL;
const TEST_DB = "stockpilot_test";

const root = path.resolve(__dirname, "../..");

export async function resetDatabase(): Promise<string> {
  if (!ADMIN_URL) throw new Error("TEST_DATABASE_ADMIN_URL is not set");
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${TEST_DB} with (force)`);
  await admin.query(`create database ${TEST_DB}`);
  await admin.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${TEST_DB}`;
  const dbUrl = url.toString();

  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  await db.query(readFileSync(path.join(root, "supabase/tests/supabase-stub.sql"), "utf8"));
  const migrationsDir = path.join(root, "supabase/migrations");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.query(readFileSync(path.join(migrationsDir, file), "utf8"));
  }
  await db.end();
  return dbUrl;
}

/**
 * Creates a user the way sign-up does. By default the user has also
 * registered a card (status "trialing", PHASE 8-2); pass `{ card: false }`
 * to keep the sign-up state ("incomplete").
 */
export async function createUser(db: Client, email: string, businessName?: string, opts: { card?: boolean } = {}) {
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
    [email, JSON.stringify(businessName ? { business_name: businessName } : {})],
  );
  if (opts.card !== false) {
    await db.query(`update public.subscriptions set status = 'trialing', trial_ends_at = now() + interval '30 days' where user_id = $1`, [rows[0].id]);
  }
  return rows[0].id;
}

type Role = "anon" | "authenticated" | "service_role";

/**
 * Runs `fn` inside a transaction as the given Supabase role, then rolls back
 * unless `commit` is true. Mirrors how PostgREST sets role + JWT claims.
 */
export async function as<T>(
  db: Client,
  role: Role,
  userId: string | null,
  fn: () => Promise<T>,
  commit = false,
): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${role}`);
    const claims = role === "service_role" ? { role } : userId ? { sub: userId, role } : { role };
    await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    const result = await fn();
    await db.query(commit ? "commit" : "rollback");
    return result;
  } catch (err) {
    await db.query("rollback");
    throw err;
  }
}
