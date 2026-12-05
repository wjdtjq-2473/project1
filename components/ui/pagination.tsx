import Link from "next/link";

export function Pagination({
  page,
  pageSize,
  total,
  hrefFor,
}: {
  page: number;
  pageSize: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const btn = "rounded-lg border border-navy-200 bg-white px-3 py-1.5 text-sm font-medium";
  return (
    <nav className="mt-4 flex items-center justify-between" aria-label="페이지 이동">
      <p className="text-sm text-navy-500">
        {page} / {pages} 페이지
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={`${btn} hover:bg-navy-50`}>
            이전
          </Link>
        ) : (
          <span className={`${btn} text-navy-200`}>이전</span>
        )}
        {page < pages ? (
          <Link href={hrefFor(page + 1)} className={`${btn} hover:bg-navy-50`}>
            다음
          </Link>
        ) : (
          <span className={`${btn} text-navy-200`}>다음</span>
        )}
      </div>
    </nav>
  );
}
