"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";

export function DeleteProductButton({ action, productName }: { action: () => Promise<FormState>; productName: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, formAction] = useActionState(async () => action(), initialFormState);

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
        삭제
      </button>
    );
  }

  return (
    <div className="w-full space-y-3 rounded-lg border border-red-200 bg-red-50 p-4" role="alertdialog" aria-label="상품 삭제 확인">
      {state.message && <Alert tone="error">{state.message}</Alert>}
      <p className="text-sm text-red-800">
        <strong>{productName}</strong> 상품을 삭제할까요? 재고 변동 기록도 함께 삭제되며 되돌릴 수 없습니다.
      </p>
      <form action={formAction} className="flex gap-2">
        <SubmitButton pendingText="삭제 중…" variant="danger">
          삭제
        </SubmitButton>
        <button
          type="button"
          onClick={() => setConfirming(false)}
          className="rounded-lg border border-navy-200 bg-white px-4 py-2 text-sm font-semibold text-navy-800 hover:bg-navy-50"
        >
          취소
        </button>
      </form>
    </div>
  );
}
