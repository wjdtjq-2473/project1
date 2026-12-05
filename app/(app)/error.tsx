"use client";

import { AlertTriangle } from "lucide-react";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md rounded-xl border border-red-200 bg-white p-6 text-center" role="alert">
      <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-red-500" aria-hidden />
      <h2 className="mb-1 text-lg font-semibold">화면을 불러오지 못했습니다</h2>
      <p className="mb-4 text-sm text-navy-500">일시적인 문제일 수 있습니다. 다시 시도해 주세요.</p>
      <button
        onClick={reset}
        className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
      >
        다시 시도
      </button>
    </div>
  );
}
