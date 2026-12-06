import { Alert } from "@/components/ui/alert";
import { daysUntilExpiry } from "@/lib/integrations/validation";

/** Days before expiry when the warning appears (Coupang allows reissue 14 days before). */
export const KEY_EXPIRY_WARN_DAYS = 14;

export function keyExpiryText(expiresAt: string | null, estimated: boolean): string {
  if (!expiresAt) return "-";
  const days = daysUntilExpiry(expiresAt);
  const left = days < 0 ? "만료됨" : days === 0 ? "오늘 만료" : `${days}일 남음`;
  return `${expiresAt}${estimated ? " (추정)" : ""} · ${left}`;
}

/** Warning shown when the Coupang API key expires within 14 days (or already did). */
export function KeyExpiryAlert({ expiresAt, estimated }: { expiresAt: string | null; estimated: boolean }) {
  if (!expiresAt) return null;
  const days = daysUntilExpiry(expiresAt);
  if (days > KEY_EXPIRY_WARN_DAYS) return null;
  return (
    <Alert tone="error">
      <p className="font-semibold">
        {days < 0 ? "쿠팡 API 키가 만료되었습니다." : `쿠팡 API 키가 ${days === 0 ? "오늘" : `${days}일 뒤`} 만료됩니다.`}
        {estimated && " (저장일 기준 추정)"}
      </p>
      <p>
        쿠팡 WING에서 키를 재발급한 뒤, 쿠팡 연동 화면에서 새 Access Key와 Secret Key를 입력해 주세요. 만료되면 동기화가 멈춥니다.
      </p>
    </Alert>
  );
}
