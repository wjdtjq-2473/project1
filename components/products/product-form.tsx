"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SelectField } from "@/components/ui/select-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { type FormState, initialFormState } from "@/lib/auth/validation";
import type { Product } from "@/lib/products/types";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

export function ProductForm({
  action,
  product,
  cancelHref,
  prefill,
}: {
  action: Action;
  product?: Product;
  cancelHref: string;
  /** New product created from a synced Coupang option (linked after saving). */
  prefill?: { coupangItemId: string; name: string; optionName: string | null };
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  const v = state.values;
  const e = state.fieldErrors ?? {};
  const isEdit = Boolean(product);

  const val = (key: string, fallback: string | number | null | undefined) => v?.[key] ?? (fallback ?? "").toString();

  return (
    <form action={formAction} className="space-y-6" noValidate>
      {state.message && <Alert tone="error">{state.message}</Alert>}
      {prefill && <input type="hidden" name="coupangItemId" value={prefill.coupangItemId} />}

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold text-navy-500">기본 정보</legend>
        <div className="sm:col-span-2">
          <Field label="상품명" name="name" required maxLength={200} defaultValue={val("name", product?.name ?? prefill?.name)} error={e.name} />
        </div>
        <Field
          label="내부 SKU"
          name="sku"
          required
          maxLength={100}
          autoCapitalize="characters"
          defaultValue={val("sku", product?.sku)}
          error={e.sku}
          hint="내 상품을 구분하는 고유 코드 (예: TS-BLK-M)"
        />
        <Field
          label="옵션명 (선택)"
          name="optionName"
          maxLength={200}
          defaultValue={val("optionName", product?.option_name ?? prefill?.optionName)}
          error={e.optionName}
          hint="예: 블랙 / M"
        />
        <SelectField
          label="상품 상태"
          name="status"
          defaultValue={val("status", product?.status ?? "active")}
          error={e.status}
          options={[
            { value: "active", label: "판매중" },
            { value: "inactive", label: "판매중지" },
          ]}
        />
        <Field
          label="판매가 (원, 선택)"
          name="salePrice"
          inputMode="decimal"
          defaultValue={val("salePrice", product?.sale_price)}
          error={e.salePrice}
          hint="입력하면 품절로 놓칠 수 있는 금액을 보여 드려요"
        />
        <Field
          label="매입 단가 (원, 선택)"
          name="unitCost"
          inputMode="decimal"
          defaultValue={val("unitCost", product?.unit_cost)}
          error={e.unitCost}
          hint="입력하면 놓칠 수 있는 이익도 계산해요"
        />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-3 text-sm font-semibold text-navy-500">재고 설정</legend>
        {!isEdit && (
          <Field
            label="초기 재고"
            name="initialStock"
            inputMode="numeric"
            required
            defaultValue={val("initialStock", 0)}
            error={e.initialStock}
            hint="지금 창고에 있는 수량"
          />
        )}
        <Field
          label="안전 재고"
          name="safetyStock"
          inputMode="numeric"
          required
          defaultValue={val("safetyStock", product?.safety_stock ?? 0)}
          error={e.safetyStock}
          hint="이 수량 이하가 되면 '재고 부족'"
        />
        <Field
          label="리드타임 (일)"
          name="leadTimeDays"
          inputMode="numeric"
          required
          defaultValue={val("leadTimeDays", product?.lead_time_days ?? 7)}
          error={e.leadTimeDays}
          hint="발주 후 입고까지 걸리는 일수"
        />
      </fieldset>
      {isEdit && (
        <p className="text-sm text-navy-500">현재 재고는 상품 상세 화면의 &lsquo;재고 조정&rsquo;에서 변경할 수 있습니다. (변경 기록이 남습니다)</p>
      )}

      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="저장 중…">{isEdit ? "변경 내용 저장" : "상품 등록"}</SubmitButton>
        <Link
          href={cancelHref}
          className="inline-flex items-center rounded-lg border border-navy-200 bg-white px-4 py-2.5 text-[15px] font-semibold text-navy-800 hover:bg-navy-50"
        >
          취소
        </Link>
      </div>
    </form>
  );
}
