"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/**
 * Credential form. Key inputs are always empty: saved keys are never sent
 * back to the browser. Leaving them blank keeps the saved keys.
 */
export function ConnectionForm({
  action,
  vendorId,
  hasSavedKeys,
  disabled,
  keyExpiresAt = null,
}: {
  action: Action;
  vendorId: string | null;
  hasSavedKeys: boolean;
  disabled: boolean;
  /** Saved expiry date (yyyy-mm-dd) when it was entered by the user, not estimated. */
  keyExpiresAt?: string | null;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const e = state.fieldErrors ?? {};
  const keyHint = hasSavedKeys ? "비워 두면 저장된 키를 그대로 사용합니다." : undefined;

  return (
    <form action={formAction} className="space-y-4" noValidate autoComplete="off">
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Vendor ID (업체 코드)"
          name="vendorId"
          required
          maxLength={50}
          spellCheck={false}
          defaultValue={state.values?.vendorId ?? vendorId ?? ""}
          error={e.vendorId}
        />
        <Field
          label="Access Key"
          name="accessKey"
          type="password"
          autoComplete="off"
          maxLength={200}
          spellCheck={false}
          placeholder={hasSavedKeys ? "저장됨 (변경 시에만 입력)" : ""}
          error={e.accessKey}
          hint={keyHint}
        />
        <Field
          label="Secret Key"
          name="secretKey"
          type="password"
          autoComplete="off"
          maxLength={200}
          spellCheck={false}
          placeholder={hasSavedKeys ? "저장됨 (변경 시에만 입력)" : ""}
          error={e.secretKey}
          hint={keyHint}
        />
      </fieldset>
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-3">
        <Field
          label="API 키 만료일 (선택)"
          name="keyExpiresAt"
          type="date"
          defaultValue={state.values?.keyExpiresAt ?? keyExpiresAt ?? ""}
          error={e.keyExpiresAt}
          hint="쿠팡 WING의 API 키 화면에 나온 유효기간입니다. 비워 두면 키 저장일로부터 180일로 계산합니다."
        />
      </fieldset>
      <SubmitButton pendingText="저장하고 확인하는 중…">{hasSavedKeys ? "저장하고 연결 확인" : "연결하기"}</SubmitButton>
    </form>
  );
}
