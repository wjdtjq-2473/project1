import { Clock } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";

export function ComingSoon({ title, description, items }: { title: string; description: string; items: string[] }) {
  return (
    <div>
      <PageHeader title={title} />
      <div className="rounded-xl border border-dashed border-navy-200 bg-white p-6 sm:p-8">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-navy-50 px-3 py-1 text-sm font-semibold text-navy-700">
          <Clock className="h-4 w-4" aria-hidden />
          준비 중인 기능입니다
        </div>
        <p className="text-navy-700">{description}</p>
        <ul className="mt-4 list-inside list-disc space-y-1 text-sm text-navy-500">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
