"use client";

import { useActionState, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";
import { formatNumber } from "@/lib/format";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function StockAdjustForm({ action, currentStock }: { action: Action; currentStock: number }) {
  const [mode, setMode] = useState<"delta" | "set">("delta");
  // One idempotency key per adjustment: created on first submit, reused if the
  // same adjustment is re-submitted after an error, cleared after success.
  const keyRef = useRef<string | null>(null);
  const [state, formAction] = useActionState(async (prev: FormState, formData: FormData) => {
    keyRef.current ??= crypto.randomUUID();
    formData.set("eventKey", keyRef.current);
    const result = await action(prev, formData);
    if (result.status === "success") keyRef.current = null;
    return result;
  }, initialFormState);

  const e = state.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="mode" value={mode} />

      <div role="radiogroup" aria-label="조정 방식" className="grid grid-cols-2 gap-2">
        {(
          [
            ["delta", "수량 더하기/빼기", "입고 +10, 파손 -2"],
            ["set", "실사 재고로 맞추기", "실제로 센 수량 입력"],
          ] as const
        ).map(([value, label, hint]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={`rounded-lg border px-3 py-2.5 text-left ${
              mode === value ? "border-brand-500 bg-brand-50 ring-2 ring-brand-500/20" : "border-navy-200 bg-white hover:bg-navy-50"
            }`}
          >
            <span className="block text-sm font-semibold text-navy-900">{label}</span>
            <span className="block text-xs text-navy-500">{hint}</span>
          </button>
        ))}
      </div>

      <Field
        label={mode === "delta" ? "변경 수량 (+ 입고 / - 출고)" : `실사 재고 (현재 ${formatNumber(currentStock)}개)`}
        name="quantity"
        inputMode="numeric"
        required
        placeholder={mode === "delta" ? "예: 10 또는 -2" : "예: 48"}
        defaultValue={state.status === "error" ? state.values?.quantity : undefined}
        error={e.quantity}
      />
      <Field
        label="메모 (선택)"
        name="note"
        maxLength={200}
        placeholder="예: 3차 입고, 파손 2개"
        defaultValue={state.status === "error" ? state.values?.note : undefined}
        error={e.note}
      />
      {e.eventKey && <Alert tone="error">{e.eventKey}</Alert>}
      <SubmitButton pendingText="조정 중…">재고 조정</SubmitButton>
    </form>
  );
}
