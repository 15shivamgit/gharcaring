import Link from "next/link";
import { Trash2 } from "lucide-react";

/** The quiet red "Delete my account" link under Sign out (P8-T02). */
export function DeleteAccountLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="flex min-h-12 items-center justify-center gap-2 rounded-[10px] font-semibold text-red-600 hover:bg-red-50"
      data-testid="delete-account-link"
    >
      <Trash2 aria-hidden="true" className="size-5" />
      {label}
    </Link>
  );
}
