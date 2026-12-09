"use client";

import { useActionState } from "react";
import { saveNotificationSettingsAction, sendTestEmailAction } from "@/app/(app)/settings/actions";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/lib/auth/validation";
import type { NotificationSettings } from "@/lib/notifications/stock-alert";

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 h-4 w-4 shrink-0 rounded border-navy-200" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-navy-500">{hint}</span>
      </span>
    </label>
  );
}

export function NotificationForm({ settings, accountEmail }: { settings: NotificationSettings; accountEmail: string }) {
  const [state, formAction] = useActionState(saveNotificationSettingsAction, initialFormState);
  const [testState, testAction] = useActionState(sendTestEmailAction, initialFormState);
  const v = state.values;
  // After a save, the checkboxes keep what was submitted (unchecked boxes are absent).
  const checked = (key: string, saved: boolean) => (v ? v[key] === "on" : saved);

  return (
    <div className="space-y-6">
      <form action={formAction} className="space-y-4" noValidate>
        {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
        <Check
          name="emailEnabled"
          label="이메일 알림 받기"
          hint="끄면 아래 알림이 모두 멈춥니다."
          defaultChecked={checked("emailEnabled", settings.email_enabled)}
        />
        <div className="space-y-3 border-l-2 border-navy-100 pl-4">
          <Check
            name="notifyStockout"
            label="재고 부족"
            hint="현재 재고가 안전재고 이하로 떨어지면 바로 알려 드립니다."
            defaultChecked={checked("notifyStockout", settings.notify_stockout)}
          />
          <Check
            name="notifyReorder"
            label="발주 필요"
            hint="판매 속도로 계산한 발주 시점에 도달하면 알려 드립니다."
            defaultChecked={checked("notifyReorder", settings.notify_reorder)}
          />
          <Check
            name="notifySpike"
            label="판매 급증"
            hint="최근 3일 판매가 평소의 2배 이상으로 늘면 알려 드립니다. 급증이 시작될 때 한 번만 보냅니다."
            defaultChecked={checked("notifySpike", settings.notify_spike)}
          />
        </div>
        <Field
          label="받을 이메일 (비우면 가입 이메일)"
          name="recipientEmail"
          type="email"
          maxLength={254}
          placeholder={accountEmail}
          defaultValue={v?.recipientEmail ?? settings.recipient_email ?? ""}
          error={state.fieldErrors?.recipientEmail}
        />
        <SubmitButton pendingText="저장 중…">알림 설정 저장</SubmitButton>
      </form>

      <form action={testAction} className="space-y-3">
        {testState.message && <Alert tone={testState.status === "success" ? "success" : "error"}>{testState.message}</Alert>}
        <SubmitButton variant="secondary" pendingText="보내는 중…">
          테스트 메일 보내기
        </SubmitButton>
      </form>
    </div>
  );
}
