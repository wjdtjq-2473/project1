"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";

/** Deletes Mock test data after the user types the confirm word. */
export function PurgeTestDataForm({
  action,
  confirmWord,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  confirmWord: string;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="space-y-3" autoComplete="off">
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-navy-800">
            확인을 위해 <strong className="text-red-700">{confirmWord}</strong>를 입력하세요
          </span>
          <input
            name="confirm"
            required
            maxLength={10}
            spellCheck={false}
            className="w-40 rounded-lg border border-navy-200 px-3 py-2 text-[15px] focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </label>
        <SubmitButton pendingText="삭제 중…" variant="danger">
          테스트 데이터 모두 삭제
        </SubmitButton>
      </div>
    </form>
  );
}
