import { FlaskConical } from "lucide-react";
import type { PaymentMode } from "@/lib/env.server";

/** Always visible while payments run in a test mode (every mode built so far). */
export function TestPaymentBanner({ mode }: { mode: PaymentMode }) {
  return (
    <div role="note" className="flex items-center gap-2 border-b border-amber-300 bg-amber-100 px-4 py-2 text-sm font-medium text-amber-900">
      <FlaskConical className="h-4 w-4 shrink-0" aria-hidden />
      <span>
        테스트 결제 — 실제로 청구되지 않음 ({mode === "mock" ? "가상 결제 모드" : "토스페이먼츠 테스트 모드"})
      </span>
    </div>
  );
}
