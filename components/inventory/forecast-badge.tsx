import { Badge, type BadgeTone } from "@/components/ui/badge";
import { type InventoryStatus, STATUS_LABELS } from "@/lib/inventory/calc";

const TONES: Record<InventoryStatus, BadgeTone> = {
  stockout: "red",
  reorder: "red",
  caution: "amber",
  ok: "green",
  insufficient_data: "gray",
};

export function ForecastBadge({ status }: { status: InventoryStatus }) {
  return <Badge tone={TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}
