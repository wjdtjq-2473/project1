import { redirect } from "next/navigation";
import { signOutAction } from "@/app/(auth)/actions";
import { AppShell } from "@/components/app/app-shell";
import { BillingBanner } from "@/components/billing/billing-banner";
import { TestPaymentBanner } from "@/components/billing/test-payment-banner";
import { requireUser } from "@/lib/auth/session";
import { getMyBilling } from "@/lib/billing/access";
import { getPaymentMode } from "@/lib/env.server";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const billing = await getMyBilling(user.id);
  // Decision: a card is registered at sign-up. Until then only the card page is open.
  if (!billing || billing.access === "needs_card") redirect("/setup/card");
  return (
    <AppShell email={user.email} signOut={signOutAction} topBanner={<TestPaymentBanner mode={getPaymentMode()} />}>
      <BillingBanner billing={billing} />
      {children}
    </AppShell>
  );
}
