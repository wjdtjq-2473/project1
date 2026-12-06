import type { InventoryMetrics } from "@/lib/inventory/calc";

export const fmtDaily = (f: InventoryMetrics | undefined) =>
  f?.dailyAverage == null ? "-" : `${f.dailyAverage.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}개`;

export const fmtCover = (f: InventoryMetrics | undefined) =>
  f?.daysOfCover == null ? "-" : f.daysOfCover === 0 ? "지금 품절" : `약 ${f.daysOfCover.toLocaleString("ko-KR")}일`;

export const fmtUnits = (n: number | null | undefined) => (n == null ? "-" : `${n.toLocaleString("ko-KR")}개`);
