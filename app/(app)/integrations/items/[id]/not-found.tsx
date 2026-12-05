import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";

export default function CoupangItemNotFound() {
  return (
    <EmptyState
      title="쿠팡 옵션을 찾을 수 없습니다"
      description="삭제되었거나 접근 권한이 없는 항목입니다."
      action={<ButtonLink href="/integrations">쿠팡 연동으로</ButtonLink>}
    />
  );
}
