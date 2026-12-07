import { Logo } from "@/components/logo";
import { TestPaymentBanner } from "@/components/billing/test-payment-banner";
import { getPaymentMode } from "@/lib/env.server";

/** Pages shown before the app itself (card registration). */
export default function SetupLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-gradient-to-b from-navy-900 to-navy-800">
      <TestPaymentBanner mode={getPaymentMode()} />
      <div className="flex flex-1 flex-col items-center px-4 py-10">
        <div className="mb-6">
          <Logo inverted />
        </div>
        <main className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl sm:p-8">{children}</main>
      </div>
    </div>
  );
}
