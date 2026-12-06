"use client";

import { useState } from "react";

type Point = { day: string; units: number };

/** Clean axis maximum: 1, 2, 5 × 10^n at or above the data max. */
function niceMax(max: number) {
  if (max <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 5, 10]) if (m * pow >= max) return m * pow;
  return 10 * pow;
}

const label = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;

/**
 * Daily units sold (single series: no legend; the card title names it).
 * Columns grow from one baseline with 4px rounded tops; hover/focus shows a
 * tooltip; the same numbers are available as a table.
 */
export function SalesChart({ data }: { data: Point[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.units)));
  const total = data.reduce((s, d) => s + d.units, 0);
  const peak = data.reduce((best, d, i) => (d.units > data[best].units ? i : best), 0);

  return (
    <div>
      <p className="mb-3 text-sm text-navy-500">
        합계 <strong className="text-lg font-semibold text-navy-900 tabular-nums">{total.toLocaleString("ko-KR")}</strong>개 · 모든 쿠팡 옵션 · 취소·반품 제외
      </p>
      <div className="flex gap-2">
        {/* y axis: clean ticks */}
        <div className="flex h-40 flex-col justify-between pb-0 text-right text-[11px] tabular-nums text-navy-500" aria-hidden>
          <span>{max}</span>
          <span>{max / 2}</span>
          <span>0</span>
        </div>
        <div className="relative flex-1">
          {/* hairline grid */}
          <div className="pointer-events-none absolute inset-x-0 top-[7px] border-t border-navy-100" aria-hidden />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-navy-100" aria-hidden />
          <div
            className="relative flex h-40 items-end gap-[2px] border-b border-navy-200"
            role="img"
            aria-label={`최근 ${data.length}일 판매량 막대그래프, 합계 ${total}개`}
            onMouseLeave={() => setActive(null)}
          >
            {data.map((d, i) => {
              const h = (d.units / max) * 100;
              return (
                <button
                  key={d.day}
                  type="button"
                  className="group relative flex h-full flex-1 items-end justify-center focus:outline-none"
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  aria-label={`${label(d.day)} ${d.units}개`}
                >
                  <span
                    className={`block w-full max-w-6 rounded-t-[4px] ${active === i ? "bg-brand-700" : "bg-brand-600"} group-focus-visible:ring-2 group-focus-visible:ring-brand-500/40`}
                    style={{ height: d.units > 0 ? `max(${h}%, 2px)` : "0" }}
                  />
                  {i === peak && d.units > 0 && active === null && (
                    <span className="absolute -translate-y-1 text-[11px] font-semibold tabular-nums text-navy-700" style={{ bottom: `${h}%` }}>
                      {d.units}
                    </span>
                  )}
                </button>
              );
            })}
            {active !== null && (
              <div
                className={`pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-lg bg-navy-900 px-2.5 py-1.5 text-xs text-white shadow ${
                  // Keep the tooltip inside the card near both ends.
                  active < data.length * 0.15 ? "" : active > data.length * 0.85 ? "-translate-x-full" : "-translate-x-1/2"
                }`}
                style={{ left: `${((active + 0.5) / data.length) * 100}%` }}
                role="status"
              >
                {label(data[active].day)} · <strong className="tabular-nums">{data[active].units.toLocaleString("ko-KR")}개</strong>
              </div>
            )}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-navy-500" aria-hidden>
            <span>{label(data[0].day)}</span>
            <span>{label(data[Math.floor(data.length / 2)].day)}</span>
            <span>{label(data[data.length - 1].day)}</span>
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-navy-500 hover:text-navy-800">표로 보기</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-navy-500">
            <tr>
              <th className="py-1 font-medium">날짜</th>
              <th className="py-1 text-right font-medium">판매량</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {data.map((d) => (
              <tr key={d.day} className="border-t border-navy-100">
                <td className="py-1">{d.day}</td>
                <td className="py-1 text-right">{d.units.toLocaleString("ko-KR")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
