import { ButtonLink } from "@/components/ui/button-link";
import { EmptyState } from "@/components/ui/empty-state";

export default function ProductNotFound() {
  return (
    <EmptyState
      title="상품을 찾을 수 없습니다"
      description="삭제되었거나 접근 권한이 없는 상품입니다."
      action={<ButtonLink href="/products">상품 목록으로</ButtonLink>}
    />
  );
}
