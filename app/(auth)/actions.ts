"use server";

import { redirect } from "next/navigation";
import { authErrorMessage } from "@/lib/auth/errors";
import {
  type FormState,
  forgotPasswordSchema,
  formToObject,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
  toFieldErrors,
} from "@/lib/auth/validation";
import { ConfigError, getSiteUrl } from "@/lib/env";
import { safeRedirectPath } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

function configErrorState(err: unknown): FormState {
  if (err instanceof ConfigError) {
    return { status: "error", message: "서비스 설정이 완료되지 않았습니다. 관리자에게 문의해 주세요." };
  }
  console.error("[auth] unexpected error", err instanceof Error ? err.name : "unknown");
  return { status: "error", message: "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요." };
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const values = { email: raw.email ?? "" };
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) return { status: "error", message: authErrorMessage(error), values };
  } catch (err) {
    return { ...configErrorState(err), values };
  }
  redirect(safeRedirectPath(raw.next));
}

export async function signupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const values = { email: raw.email ?? "", businessName: raw.businessName ?? "" };
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };

  let signedIn = false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        emailRedirectTo: `${getSiteUrl()}/auth/confirm?next=/dashboard`,
        data: parsed.data.businessName ? { business_name: parsed.data.businessName } : {},
      },
    });
    if (error) return { status: "error", message: authErrorMessage(error), values };
    signedIn = Boolean(data.session);
  } catch (err) {
    return { ...configErrorState(err), values };
  }

  // E-mail confirmation disabled in Supabase -> already signed in.
  if (signedIn) redirect("/dashboard?notice=welcome");

  // Same message whether or not the address already existed (no account enumeration).
  return {
    status: "success",
    message: "인증 메일을 보냈습니다. 메일함에서 링크를 눌러 가입을 완료해 주세요.",
  };
}

export async function forgotPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = formToObject(formData);
  const parsed = forgotPasswordSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: { email: raw.email ?? "" } };
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
      redirectTo: `${getSiteUrl()}/auth/confirm?next=/reset-password`,
    });
    // Only surface rate limiting; never reveal whether the e-mail exists.
    if (error && (error.status === 429 || error.code?.startsWith("over_"))) {
      return { status: "error", message: authErrorMessage(error) };
    }
  } catch (err) {
    return configErrorState(err);
  }
  return {
    status: "success",
    message: "가입된 이메일이라면 비밀번호 재설정 링크가 발송됩니다. 메일함을 확인해 주세요.",
  };
}

export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = resetPasswordSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { status: "error", fieldErrors: toFieldErrors(parsed.error) };

  try {
    const supabase = await createClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { status: "error", message: "재설정 링크가 만료되었습니다. 비밀번호 재설정을 다시 요청해 주세요." };
    }
    const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
    if (error) return { status: "error", message: authErrorMessage(error) };
  } catch (err) {
    return configErrorState(err);
  }
  redirect("/dashboard?notice=password-updated");
}

export async function signOutAction() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch (err) {
    configErrorState(err);
  }
  redirect("/login");
}
