import { UserX } from "lucide-react";
import { eraseOn } from "@/lib/privacy/erasure";
import { fmt } from "@/lib/i18n/format";
import { formatDateIST } from "@/lib/utils/dates";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";

/** Staff see that a customer or partner deleted their account, or that it was erased (P8-T02). */
export function AccountDeletedNote({
  deletedAt,
  anonymisedAt,
  locale,
  t,
}: {
  deletedAt: Date | null;
  anonymisedAt: Date | null;
  locale: Locale;
  t: Messages["admin"]["privacy"];
}) {
  if (!deletedAt) return null;
  const text = anonymisedAt
    ? fmt(t.erasedNote, { date: formatDateIST(anonymisedAt, locale) })
    : fmt(t.deletedNote, { deleted: formatDateIST(deletedAt, locale), erase: formatDateIST(eraseOn(deletedAt), locale) });
  return (
    <p role="note" className="flex items-start gap-2 rounded-md border border-border bg-navy-50 p-3 text-sm text-ink" data-testid="account-deleted">
      <UserX aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
      {text}
    </p>
  );
}
