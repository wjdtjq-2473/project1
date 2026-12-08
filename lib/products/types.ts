export type StockState = "out" | "low" | "ok";

export type Product = {
  id: string;
  name: string;
  sku: string;
  option_name: string | null;
  current_stock: number;
  safety_stock: number;
  lead_time_days: number;
  unit_cost: number | null;
  /** Selling price typed in by the seller (only used for the loss estimate). */
  sale_price: number | null;
  status: "active" | "inactive";
  stock_state: StockState;
  tracking_started_at: string;
  created_at: string;
  updated_at: string;
};

export type StockMovement = {
  id: string;
  product_id: string;
  quantity_delta: number;
  stock_after: number;
  reason: "initial" | "manual_adjust" | "sale" | "cancel" | "return_restock" | "test_cleanup";
  note: string | null;
  created_at: string;
  products?: { name: string; option_name: string | null } | null;
};

export const STOCK_STATE_LABELS: Record<StockState, string> = {
  out: "품절",
  low: "재고 부족",
  ok: "정상",
};

export const MOVEMENT_REASON_LABELS: Record<StockMovement["reason"], string> = {
  initial: "초기 재고",
  manual_adjust: "수동 조정",
  sale: "판매",
  cancel: "주문 취소",
  return_restock: "반품 입고",
  test_cleanup: "테스트 데이터 정리",
};

export const PRODUCT_COLUMNS =
  "id, name, sku, option_name, current_stock, safety_stock, lead_time_days, unit_cost, sale_price, status, stock_state, tracking_started_at, created_at, updated_at";
