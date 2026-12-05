import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;

const email = z
  .string({ error: "이메일을 입력해 주세요." })
  .trim()
  .toLowerCase()
  .min(1, "이메일을 입력해 주세요.")
  .max(254, "이메일이 너무 깁니다.")
  .pipe(z.email("올바른 이메일 형식이 아닙니다."));

const password = z
  .string({ error: "비밀번호를 입력해 주세요." })
  .min(PASSWORD_MIN_LENGTH, `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`)
  .max(72, "비밀번호는 72자 이하여야 합니다.")
  .regex(/[A-Za-z]/, "비밀번호에 영문자를 포함해 주세요.")
  .regex(/[0-9]/, "비밀번호에 숫자를 포함해 주세요.");

const businessName = z
  .string()
  .trim()
  .max(100, "사업자명은 100자 이하로 입력해 주세요.")
  .optional()
  .transform((v) => (v ? v : undefined));

/** Runs the "passwords match" check even when other fields have errors. */
const passwordMatch = {
  path: ["passwordConfirm"],
  message: "비밀번호가 일치하지 않습니다.",
  when: (payload: { value: unknown }) => {
    const v = payload.value as { password?: unknown; passwordConfirm?: unknown } | undefined;
    return typeof v?.password === "string" && typeof v?.passwordConfirm === "string";
  },
};

export const loginSchema = z.object({
  email,
  password: z.string({ error: "비밀번호를 입력해 주세요." }).min(1, "비밀번호를 입력해 주세요.").max(72),
});

export const signupSchema = z
  .object({
    email,
    password,
    passwordConfirm: z.string(),
    businessName,
    agreeTerms: z.literal("on", { error: "이용약관 및 개인정보처리방침에 동의해 주세요." }),
  })
  .refine((v) => v.password === v.passwordConfirm, passwordMatch);

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z
  .object({ password, passwordConfirm: z.string() })
  .refine((v) => v.password === v.passwordConfirm, passwordMatch);

export const profileSchema = z.object({
  businessName: z.string().trim().max(100, "사업자명은 100자 이하로 입력해 주세요."),
  contactName: z.string().trim().max(50, "담당자명은 50자 이하로 입력해 주세요."),
});

/** Shape returned by every form server action. */
export type FormState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
};

export const initialFormState: FormState = { status: "idle" };

export function toFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function formToObject(formData: FormData): Record<string, string> {
  const obj: Record<string, string> = {};
  formData.forEach((value, key) => {
    if (typeof value === "string" && !key.startsWith("$")) obj[key] = value;
  });
  return obj;
}
