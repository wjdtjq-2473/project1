/** Plan helpers. max_products === null means unlimited. */
export type ProductLimit = number | null;

export function isAtProductLimit(maxProducts: ProductLimit | undefined, count: number): boolean {
  // Careful: in JS `count >= null` is true, so null must be handled first.
  if (maxProducts === null || maxProducts === undefined) return false;
  return count >= maxProducts;
}

export function formatProductLimit(maxProducts: ProductLimit | undefined): string {
  return maxProducts === null || maxProducts === undefined ? "무제한" : `${maxProducts.toLocaleString("ko-KR")}개`;
}
