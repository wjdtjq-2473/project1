/**
 * Errors a provider may throw. `message` is always a safe, fixed Korean
 * sentence: provider responses and credentials never end up in it.
 */
export type CoupangErrorKind = "auth" | "api" | "not_available";

export class CoupangError extends Error {
  constructor(
    readonly kind: CoupangErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "CoupangError";
  }
}

export const COUPANG_MESSAGES = {
  auth: "인증에 실패했습니다. Access Key, Secret Key, Vendor ID를 다시 확인해 주세요.",
  api: "쿠팡 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  not_available: "실제 쿠팡 API 연동은 아직 준비 중입니다. 현재는 테스트(Mock) 모드만 사용할 수 있습니다.",
} as const;

export function coupangError(kind: CoupangErrorKind) {
  return new CoupangError(kind, COUPANG_MESSAGES[kind]);
}
