"use client";

import { useActionState, useState } from "react";
import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";

/** A single-button form that runs a server action and shows its result. */
export function ActionButton({
  action,
  children,
  pendingText,
  variant = "secondary",
  confirmText,
  disabled = false,
}: {
  action: (prev: FormState) => Promise<FormState>;
  children: ReactNode;
  pendingText: string;
  variant?: "primary" | "secondary" | "danger";
  /** When set, asks for confirmation inline before running. */
  confirmText?: string;
  disabled?: boolean;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const [confirming, setConfirming] = useState(false);

  const message = state.message && (
    <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>
  );

  if (confirmText && !confirming) {
    return (
      <div className="space-y-2">
        {message}
        <button
          type="button"
          disabled={disabled}
          onClick={() => setConfirming(true)}
          className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-[15px] font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          {children}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {message}
      {confirmText && <p className="text-sm text-red-800">{confirmText}</p>}
      <form action={formAction} className="flex flex-wrap gap-2">
        <fieldset disabled={disabled} className="contents">
          <SubmitButton pendingText={pendingText} variant={variant}>
            {children}
          </SubmitButton>
        </fieldset>
        {confirmText && (
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="rounded-lg border border-navy-200 bg-white px-4 py-2 text-sm font-semibold text-navy-800 hover:bg-navy-50"
          >
            취소
          </button>
        )}
      </form>
    </div>
  );
}
