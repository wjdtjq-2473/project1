"use client";

import { useState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { loadTossPayments } from "@tosspayments/tosspayments-sdk";

/**
 * Opens the Toss Payments card registration window (test client key only).
 * On success Toss redirects to successUrl with ?customerKey=&authKey=,
 * on failure to failUrl with ?code=&message= (official SDK docs).
 */
export function TossCardButton({
  clientKey,
  customerKey,
  successUrl,
  failUrl,
  label,
}: {
  clientKey: string;
  customerKey: string;
  successUrl: string;
  failUrl: string;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      const toss = await loadTossPayments(clientKey);
      const payment = toss.payment({ customerKey });
      await payment.requestBillingAuth({ method: "CARD", successUrl, failUrl });
    } catch {
      // Also thrown when the user closes the window (UserCancelError).
      setError("카드 등록이 완료되지 않았습니다. 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-3 text-[15px] font-semibold text-white hover:bg-brand-700 disabled:bg-brand-600/60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CreditCard className="h-4 w-4" aria-hidden />}
        {label}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
