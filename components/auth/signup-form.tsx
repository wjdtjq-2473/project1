"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signupAction } from "@/app/(auth)/actions";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState, PASSWORD_MIN_LENGTH } from "@/lib/auth/validation";

export function SignupForm() {
  const [state, formAction] = useActionState(signupAction, initialFormState);

  if (state.status === "success") {
    return (
      <div className="space-y-4">
        <Alert tone="success">{state.message}</Alert>
        <p className="text-sm text-navy-500">메일이 보이지 않으면 스팸함도 확인해 주세요.</p>
        <Link href="/login" className="block text-center text-sm font-semibold text-brand-600 hover:underline">
          로그인 화면으로 이동
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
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
        label="사업자명 (선택)"
        name="businessName"
        autoComplete="organization"
        maxLength={100}
        defaultValue={state.values?.businessName}
        error={state.fieldErrors?.businessName}
        hint="설정 화면에서 언제든 바꿀 수 있어요."
      />
      <Field
        label="비밀번호"
        name="password"
        type="password"
        autoComplete="new-password"
        required
        error={state.fieldErrors?.password}
        hint={`영문과 숫자를 포함해 ${PASSWORD_MIN_LENGTH}자 이상`}
      />
      <Field
        label="비밀번호 확인"
        name="passwordConfirm"
        type="password"
        autoComplete="new-password"
        required
        error={state.fieldErrors?.passwordConfirm}
      />
      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm text-navy-700">
          <input type="checkbox" name="agreeTerms" className="mt-0.5 h-4 w-4 rounded border-navy-200" />
          <span>이용약관과 개인정보처리방침에 동의합니다. (필수)</span>
        </label>
        {state.fieldErrors?.agreeTerms && <p className="text-sm text-red-600">{state.fieldErrors.agreeTerms}</p>}
      </div>
      <SubmitButton className="w-full" pendingText="가입 처리 중…">
        무료로 가입하기
      </SubmitButton>
      <p className="text-center text-sm text-navy-500">
        이미 계정이 있으신가요?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:underline">
          로그인
        </Link>
      </p>
    </form>
  );
}
