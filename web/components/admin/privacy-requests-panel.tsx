import Link from "next/link";
import type { Actor } from "@/lib/auth/actor";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { openPrivacyRequestsOf } from "@/lib/data/admin-privacy";
import { createPrivacyRequestAction } from "@/lib/actions/admin-system";
import { PrivacySlaChip } from "@/components/admin/privacy-sla-chip";
import { PrivacyRequestForm } from "@/components/admin/privacy-request-form";

/** A person's open privacy requests and "Log a privacy request" (AC-T16), on the customer and partner pages. */
export async function PrivacyRequestsPanel({ actor, userId, locale, t, te }: { actor: Actor; userId: string; locale: Locale; t: Messages["admin"]["pr"]; te: Messages["errors"] }) {
  const open = await openPrivacyRequestsOf(actor, userId);
  const base = `/${locale}/admin/privacy`;
  const now = new Date();
  return (
    <div className="w-full space-y-3">
      {open.length > 0 ? (
        <div className="space-y-1" data-testid="privacy-open">
          <h3 className="text-sm font-semibold">{t.openOnes}</h3>
          <ul className="space-y-1">
            {open.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                <Link href={`${base}/${r.id}`} className="font-semibold text-navy-700 hover:underline">
                  {t.types[r.type]}
                </Link>
                <PrivacySlaChip dueAt={r.dueAt} status="open" now={now} locale={locale} t={t} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <PrivacyRequestForm userId={userId} base={base} action={createPrivacyRequestAction} t={t} te={te} />
    </div>
  );
}
