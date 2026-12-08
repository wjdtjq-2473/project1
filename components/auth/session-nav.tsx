import Link from "next/link";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/app/(auth)/actions";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";

/**
 * Header links for pages outside the app screen (home, guide).
 * Signed in: "go to the app" + 로그아웃. Signed out: 로그인 + 무료로 시작하기.
 */
export async function SessionNav({ tone = "light" }: { tone?: "light" | "dark" }) {
  let user: SessionUser | null = null;
  try {
    user = await getCurrentUser();
  } catch {
    user = null; // Supabase not configured: show the signed-out links.
  }
  const subtle =
    tone === "dark" ? "text-navy-100 hover:text-white hover:bg-white/10" : "text-navy-700 hover:text-navy-900 hover:bg-navy-50";

  if (!user) {
    return (
      <nav className="flex items-center gap-2">
        <Link href="/login" className={`rounded-lg px-3 py-2 text-sm font-medium ${subtle}`}>
          로그인
        </Link>
        <Link href="/signup" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          무료로 시작하기
        </Link>
      </nav>
    );
  }
  return (
    <nav className="flex items-center gap-2">
      <Link href="/dashboard" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
        StockPilot 열기
      </Link>
      <form action={signOutAction}>
        <button type="submit" className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${subtle}`}>
          <LogOut className="h-4 w-4" aria-hidden />
          로그아웃
        </button>
      </form>
    </nav>
  );
}
