"use client";

import { Loader2 } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { type FormState, initialFormState } from "@/lib/auth/validation";
import { skuForVendorItem } from "@/lib/products/bulk";

type Item = { id: string; vendor_item_id: string; item_name: string; option_name: string | null };
type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const input =
  "block w-full rounded-md border bg-white px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";

/**
 * One row per unlinked Coupang option. The seller types today's stock
 * (and, optionally, prices); each checked row becomes a product linked to
 * that option. Nothing is matched by name.
 */
export function BulkCreateForm({ items, action }: { items: Item[]; action: Action }) {
  const [state, formAction, pending] = useActionState(action, initialFormState);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const pickedBefore = v.pick !== undefined ? new Set(v.pick.split(",").filter(Boolean)) : null;
  const [picked, setPicked] = useState<Set<string>>(() => pickedBefore ?? new Set(items.map((i) => i.id)));
  const all = picked.size === items.length;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const err = (k: string) => (e[k] ? `border-red-400` : "border-navy-200");

  return (
    <form
      className="space-y-5"
      noValidate
      // Submitted by hand so React does not reset the fields after an error
      // (a reset would put the checkboxes back out of step with `picked`).
      onSubmit={(ev) => {
        ev.preventDefault();
        const data = new FormData(ev.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      {state.message && <Alert tone={state.status === "success" ? "success" : "error"}>{state.message}</Alert>}

      <fieldset className="grid gap-4 rounded-xl border border-navy-100 bg-navy-50/50 p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-semibold text-navy-700">모든 상품에 같이 쓸 값 (나중에 상품마다 바꿀 수 있어요)</legend>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-navy-800">안전 재고 (개)</span>
          <input name="safetyStock" inputMode="numeric" defaultValue={v.safetyStock ?? "0"} className={`${input} ${err("safetyStock")}`} />
          <span className="block text-xs text-navy-500">{e.safetyStock ?? "이 수량 이하로 떨어지면 '재고 부족'으로 알려 드려요."}</span>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-navy-800">리드타임 (일)</span>
          <input name="leadTimeDays" inputMode="numeric" defaultValue={v.leadTimeDays ?? "7"} className={`${input} ${err("leadTimeDays")}`} />
          <span className="block text-xs text-navy-500">{e.leadTimeDays ?? "공급처에 주문하고 물건이 도착하기까지 걸리는 날짜예요."}</span>
        </label>
      </fieldset>

      <div className="overflow-x-auto rounded-xl border border-navy-100 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-navy-50 text-left text-xs font-semibold text-navy-500">
            <tr>
              <th scope="col" className="w-10 px-3 py-3">
                <input
                  type="checkbox"
                  aria-label="모두 선택"
                  checked={all}
                  onChange={() => setPicked(all ? new Set() : new Set(items.map((i) => i.id)))}
                />
              </th>
              <th scope="col" className="px-3 py-3">쿠팡 상품 / 옵션</th>
              <th scope="col" className="w-32 px-3 py-3 text-right">
                지금 재고 <span className="text-red-600">*</span>
              </th>
              <th scope="col" className="w-36 px-3 py-3 text-right">판매가 (원, 선택)</th>
              <th scope="col" className="w-36 px-3 py-3 text-right">매입 단가 (원, 선택)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {items.map((it) => {
              const on = picked.has(it.id);
              return (
                <tr key={it.id} data-item-id={it.id} className={on ? "" : "bg-navy-50/50 text-navy-500"}>
                  <td className="px-3 py-2.5 align-top">
                    <input type="checkbox" name="pick" value={it.id} checked={on} onChange={() => toggle(it.id)} aria-label={`${it.item_name} 만들기`} />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <p className="font-medium text-navy-900">{it.item_name}</p>
                    <p className="text-xs text-navy-500">
                      {it.option_name ? `${it.option_name} · ` : ""}옵션 ID <span className="font-mono">{it.vendor_item_id}</span> · SKU{" "}
                      <span className="font-mono">{skuForVendorItem(it.vendor_item_id)}</span>
                    </p>
                  </td>
                  {(["stock", "price", "cost"] as const).map((k) => (
                    <td key={k} className="px-3 py-2.5 align-top">
                      <input
                        name={`${k}_${it.id}`}
                        inputMode={k === "stock" ? "numeric" : "decimal"}
                        disabled={!on}
                        defaultValue={v[`${k}_${it.id}`] ?? ""}
                        placeholder={k === "stock" ? "예: 25" : ""}
                        aria-label={`${it.item_name} ${k === "stock" ? "지금 재고" : k === "price" ? "판매가" : "매입 단가"}`}
                        aria-invalid={e[`${k}_${it.id}`] ? true : undefined}
                        className={`${input} ${err(`${k}_${it.id}`)}`}
                      />
                      {e[`${k}_${it.id}`] && <p className="mt-1 text-xs text-red-600">{e[`${k}_${it.id}`]}</p>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending || picked.size === 0}
          aria-busy={pending}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-[15px] font-semibold text-white hover:bg-brand-700 disabled:bg-brand-600/60"
        >
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {pending ? "만드는 중…" : `고른 ${picked.size}개 상품 만들기`}
        </button>
        <p className="text-xs text-navy-500">
          쿠팡의 재고·가격은 바꾸지 않습니다. 만든 뒤 들어오는 주문부터 재고에서 빠지고, 지난 30일 주문은 판매량 계산에만 씁니다.
        </p>
      </div>
    </form>
  );
}
