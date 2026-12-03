import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center gap-1 font-semibold text-navy-700">
      <ChevronLeft aria-hidden="true" className="size-5" />
      {label}
    </Link>
  );
}
