import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

const STYLES = {
  error: { box: "border-red-200 bg-red-50 text-red-800", Icon: AlertCircle },
  success: { box: "border-emerald-200 bg-emerald-50 text-emerald-800", Icon: CheckCircle2 },
  info: { box: "border-brand-500/20 bg-brand-50 text-navy-800", Icon: Info },
} as const;

export function Alert({ tone, children }: { tone: keyof typeof STYLES; children: ReactNode }) {
  const { box, Icon } = STYLES[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-2 rounded-lg border px-3 py-2.5 text-sm ${box}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}
