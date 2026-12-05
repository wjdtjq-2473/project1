/**
 * Translate Supabase Auth errors into friendly Korean messages.
 * Unknown errors get a generic message so internal details never leak.
 */
const MESSAGES: Record<string, string> = {
  invalid_credentials: "이메일 또는 비밀번호가 올바르지 않습니다.",
  email_not_confirmed: "이메일 인증이 완료되지 않았습니다. 받은 편지함의 인증 메일을 확인해 주세요.",
  user_already_exists: "이미 가입된 이메일입니다. 로그인하거나 비밀번호를 재설정해 주세요.",
  email_exists: "이미 가입된 이메일입니다. 로그인하거나 비밀번호를 재설정해 주세요.",
  weak_password: "비밀번호가 너무 약합니다. 영문과 숫자를 섞어 8자 이상으로 입력해 주세요.",
  same_password: "이전과 다른 비밀번호를 입력해 주세요.",
  over_email_send_rate_limit: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
  over_request_rate_limit: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
  signup_disabled: "현재 신규 가입이 중단되었습니다. 고객센터로 문의해 주세요.",
  session_expired: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
  session_not_found: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
  otp_expired: "인증 링크가 만료되었거나 이미 사용되었습니다. 다시 요청해 주세요.",
};

export const GENERIC_AUTH_ERROR = "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.";

export function authErrorMessage(error: { code?: string | null; status?: number } | null | undefined): string {
  if (!error) return GENERIC_AUTH_ERROR;
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 429) return MESSAGES.over_request_rate_limit;
  return GENERIC_AUTH_ERROR;
}
