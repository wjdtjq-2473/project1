import { signOutAction } from "@/app/(auth)/actions";
import { AppShell } from "@/components/app/app-shell";
import { requireUser } from "@/lib/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  return (
    <AppShell email={user.email} signOut={signOutAction}>
      {children}
    </AppShell>
  );
}
