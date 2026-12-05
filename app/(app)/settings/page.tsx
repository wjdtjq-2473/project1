import type { Metadata } from "next";
import Link from "next/link";
import { ProfileForm } from "@/components/app/profile-form";
import { requireUser } from "@/lib/auth/session";
import { getMyPlan, getMyProfile } from "@/lib/data/account";

export const metadata: Metadata = { title: "설정" };

export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const [profile, plan] = await Promise.all([getMyProfile(user.id), getMyPlan(user.id)]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">설정</h1>

      <section className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">사업자 프로필</h2>
        <div className="max-w-md">
          <ProfileForm businessName={profile?.business_name ?? ""} contactName={profile?.contact_name ?? ""} />
        </div>
      </section>

      <section className="rounded-xl border border-navy-100 bg-white p-5 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold">계정</h2>
        <dl className="grid max-w-md grid-cols-[110px_1fr] gap-y-3 text-sm">
          <dt className="text-navy-500">이메일</dt>
          <dd className="break-all font-medium">{user.email}</dd>
          <dt className="text-navy-500">요금제</dt>
          <dd className="font-medium">{plan?.name ?? "-"}</dd>
          <dt className="text-navy-500">비밀번호</dt>
          <dd>
            <Link href="/reset-password" className="font-medium text-brand-600 hover:underline">
              비밀번호 변경
            </Link>
          </dd>
        </dl>
      </section>
    </div>
  );
}
