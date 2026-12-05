import type { ReactNode } from "react";

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-navy-200 bg-white px-6 py-12 text-center">
      {icon && <div className="mb-3 text-navy-200">{icon}</div>}
      <p className="font-semibold text-navy-800">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-navy-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
