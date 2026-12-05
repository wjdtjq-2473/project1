import { Badge, type BadgeTone } from "@/components/ui/badge";
import { STOCK_STATE_LABELS, type StockState } from "@/lib/products/types";

const TONE: Record<StockState, BadgeTone> = { out: "red", low: "amber", ok: "green" };

export function StockBadge({ state }: { state: StockState }) {
  return <Badge tone={TONE[state]}>{STOCK_STATE_LABELS[state]}</Badge>;
}

export function ProductStatusBadge({ status }: { status: "active" | "inactive" }) {
  return status === "active" ? <Badge tone="blue">판매중</Badge> : <Badge tone="gray">판매중지</Badge>;
}
