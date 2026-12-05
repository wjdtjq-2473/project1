import { Logo } from "@/components/logo";
import { isSupabaseConfigured } from "@/lib/env";
import { Alert } from "@/components/ui/alert";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col items-center justify-center bg-gradient-to-b from-navy-900 to-navy-800 px-4 py-10">
      <div className="mb-6">
        <Logo inverted />
      </div>
      <main className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl sm:p-8">
        {!isSupabaseConfigured() && (
          <div className="mb-4">
            <Alert tone="error">서비스 설정(Supabase)이 아직 완료되지 않아 로그인할 수 없습니다.</Alert>
          </div>
        )}
        {children}
      </main>
      <p className="mt-6 text-xs text-navy-200">© StockPilot · 쿠팡 판매자를 위한 재고 관리</p>
    </div>
  );
}
