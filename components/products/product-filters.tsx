import { Search } from "lucide-react";
import type { ProductListQuery } from "@/lib/products/validation";

/** Plain GET form: works without JavaScript and keeps filters in the URL. */
export function ProductFilters({ query, action = "/products" }: { query: ProductListQuery; action?: string }) {
  const selectCls =
    "rounded-lg border border-navy-200 bg-white px-3 py-2 text-sm text-navy-900 shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";
  return (
    <form method="get" action={action} className="mb-4 flex flex-col gap-2 sm:flex-row" role="search">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-500" aria-hidden />
        <label htmlFor="q" className="sr-only">
          상품 검색
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={query.q}
          maxLength={50}
          placeholder="상품명, SKU, 옵션명 검색"
          className="w-full rounded-lg border border-navy-200 bg-white py-2 pl-9 pr-3 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
        />
      </div>
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="status">
          상품 상태
        </label>
        <select id="status" name="status" defaultValue={query.status} className={selectCls}>
          <option value="all">전체 상태</option>
          <option value="active">판매중</option>
          <option value="inactive">판매중지</option>
        </select>
        <label className="sr-only" htmlFor="stock">
          재고 상태
        </label>
        <select id="stock" name="stock" defaultValue={query.stock} className={selectCls}>
          <option value="all">전체 재고</option>
          <option value="out">품절</option>
          <option value="low">재고 부족</option>
          <option value="ok">정상</option>
        </select>
        <button type="submit" className="rounded-lg bg-navy-800 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-700">
          검색
        </button>
      </div>
    </form>
  );
}
