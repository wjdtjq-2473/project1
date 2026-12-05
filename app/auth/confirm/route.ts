import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeRedirectPath } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

/**
 * Landing point for links in Supabase auth e-mails (sign-up confirmation,
 * password recovery). Supports both the token_hash template (recommended,
 * works on any device) and the PKCE ?code= flow.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const next = safeRedirectPath(searchParams.get("next"));

  const fail = () => NextResponse.redirect(new URL("/login?error=link-invalid", request.url));

  try {
    const supabase = await createClient();
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
      if (error) return fail();
      const target = type === "recovery" ? "/reset-password" : next;
      return NextResponse.redirect(new URL(target, request.url));
    }
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return fail();
      return NextResponse.redirect(new URL(next, request.url));
    }
  } catch {
    return fail();
  }
  return fail();
}
