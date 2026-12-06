/**
 * Errors a provider may throw. `message` is always a safe, fixed Korean
 * sentence: provider responses and credentials never end up in it.
 */
export type CoupangErrorKind = "auth" | "ip" | "api" | "not_available";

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
  ip: "쿠팡에 등록되지 않은 IP에서 요청해 거절되었습니다. 쿠팡 WING의 API 연동 정보(IP 주소)를 확인해 주세요. 수정 후 반영까지 최대 30분이 걸립니다.",
  api: "쿠팡 서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.",
  not_available:
    "실제 쿠팡 연동은 검증 전(베타)이라 꺼져 있습니다. 서버 설정에서 COUPANG_LIVE_BETA=true를 켠 경우에만 사용할 수 있습니다.",
} as const;

export function coupangError(kind: CoupangErrorKind) {
  return new CoupangError(kind, COUPANG_MESSAGES[kind]);
}
