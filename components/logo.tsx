import Link from "next/link";
import { PackageSearch } from "lucide-react";

export function Logo({ href = "/", inverted = false }: { href?: string; inverted?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-2" aria-label="StockPilot 홈">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
        <PackageSearch className="h-5 w-5" aria-hidden />
      </span>
      <span className={`text-lg font-bold tracking-tight ${inverted ? "text-white" : "text-navy-900"}`}>
        StockPilot
      </span>
    </Link>
  );
}
