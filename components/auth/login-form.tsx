"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginAction } from "@/app/(auth)/actions";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/lib/auth/validation";

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [state, formAction] = useActionState(loginAction, initialFormState);
  return (
    <form action={formAction} className="space-y-4" noValidate>
      {notice && <Alert tone="info">{notice}</Alert>}
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field
        label="이메일"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        required
        defaultValue={state.values?.email}
        error={state.fieldErrors?.email}
      />
      <Field
        label="비밀번호"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={state.fieldErrors?.password}
      />
      <div className="flex justify-end">
        <Link href="/forgot-password" className="text-sm font-medium text-brand-600 hover:underline">
          비밀번호를 잊으셨나요?
        </Link>
      </div>
      <SubmitButton className="w-full" pendingText="로그인 중…">
        로그인
      </SubmitButton>
      <p className="text-center text-sm text-navy-500">
        아직 계정이 없으신가요?{" "}
        <Link href="/signup" className="font-semibold text-brand-600 hover:underline">
          무료로 시작하기
        </Link>
      </p>
    </form>
  );
}
