"use client";

import { useActionState } from "react";
import { updateProfileAction } from "@/app/(app)/settings/actions";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/lib/auth/validation";

export function ProfileForm({ businessName, contactName }: { businessName: string; contactName: string }) {
  const [state, formAction] = useActionState(updateProfileAction, initialFormState);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
      <Field
        label="사업자명"
        name="businessName"
        maxLength={100}
        autoComplete="organization"
        defaultValue={state.values?.businessName ?? businessName}
        error={state.fieldErrors?.businessName}
      />
      <Field
        label="담당자명"
        name="contactName"
        maxLength={50}
        autoComplete="name"
        defaultValue={state.values?.contactName ?? contactName}
        error={state.fieldErrors?.contactName}
      />
      <SubmitButton pendingText="저장 중…">저장</SubmitButton>
    </form>
  );
}
