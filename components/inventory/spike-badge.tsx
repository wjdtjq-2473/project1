import { Flame } from "lucide-react";
import { formatPerDay, formatRatio, type SalesSpike } from "@/lib/inventory/spike";

/** "급증" mark next to a product whose last-3-day sales jumped (PHASE 9). */
export function SpikeBadge({ spike }: { spike: SalesSpike }) {
  const title =
    spike.ratio === null
      ? `최근 3일 ${spike.recentUnits}개 판매 (평소엔 거의 안 팔림)`
      : `평소 ${formatPerDay(spike.usualDaily)} → 최근 ${formatPerDay(spike.recentDaily)}`;
  return (
    <span
      data-spike-badge
      title={title}
      className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700 ring-1 ring-inset ring-orange-200"
    >
      <Flame className="h-3 w-3" aria-hidden />
      급증{spike.ratio !== null && ` ${formatRatio(spike.ratio)}`}
    </span>
  );
}
