import { Loader2 } from "lucide-react";

export default function Loading() {
  return (
    <div className="flex items-center justify-center py-24 text-navy-500" role="status">
      <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden />
      불러오는 중…
    </div>
  );
}
