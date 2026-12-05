import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseSecretKey } from "@/lib/env.server";

/**
 * Privileged client (Secret / service_role key). It BYPASSES row level
 * security, so every query made with it must filter by the user id that
 * came from requireUser() on the server — never from form input.
 * Use only in server-side service modules.
 */
export function createAdminClient() {
  const { url, secretKey } = getSupabaseSecretKey();
  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
