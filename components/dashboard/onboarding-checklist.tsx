import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";

export type OnboardingStep = { key: string; title: string; detail: string; href: string; cta: string; done: boolean };

/** "시작하기" — the four steps from sign-up to the first stock-out warning. */
export function OnboardingChecklist({ steps }: { steps: OnboardingStep[] }) {
  const next = steps.find((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <section data-onboarding className="rounded-xl border border-brand-500/30 bg-brand-50 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-navy-900">시작하기 · 5분이면 끝나요</h2>
        <span className="text-sm text-navy-500">
          {doneCount} / {steps.length} 완료
        </span>
      </div>
      <ol className="mt-4 grid gap-3 md:grid-cols-4">
        {steps.map((s, i) => {
          const current = next?.key === s.key;
          return (
            <li
              key={s.key}
              data-step={s.key}
              data-done={s.done ? "true" : "false"}
              className={`rounded-lg border bg-white p-3 ${current ? "border-brand-500 ring-2 ring-brand-500/20" : "border-navy-100"}`}
            >
              <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
                {s.done ? <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden /> : <Circle className="h-5 w-5 text-navy-200" aria-hidden />}
                {i + 1}. {s.title}
                <span className="sr-only">{s.done ? "(완료)" : "(할 일)"}</span>
              </p>
              <p className="mt-1 text-xs text-navy-500">{s.detail}</p>
              {!s.done && (
                <Link
                  href={s.href}
                  className={`mt-2 inline-block rounded-md px-3 py-1.5 text-sm font-semibold ${current ? "bg-brand-600 text-white hover:bg-brand-700" : "text-brand-700 hover:underline"}`}
                >
                  {s.cta}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-xs text-navy-500">
        막히면{" "}
        <Link href="/guide" className="font-medium text-brand-700 underline">
          사용 가이드
        </Link>
        를 보세요. 그림과 함께 한 단계씩 설명해 드려요.
      </p>
    </section>
  );
}
