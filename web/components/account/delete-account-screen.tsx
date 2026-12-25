import Link from "next/link";
import { ArrowLeft, Clock, FileText, LogOut, RotateCcw, ShieldX } from "lucide-react";
import type { AppSession } from "@/lib/auth/session";
import { getOwnDeletionBlock } from "@/lib/data/account-deletion";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { DeleteAccountForm } from "./delete-account-form";

/**
 * "Delete my account" for customers and partners (P8-T02, guides/05 §5.1, 08 §1.3/§1.4): what
 * happens, then either the reason it can't be done now (with a way forward) or the form.
 */
export async function DeleteAccountScreen({ session, locale, backHref }: { session: AppSession; locale: Locale; backHref: string }) {
  const [t, block] = await Promise.all([getDictionary(), getOwnDeletionBlock(session.actor)]);
  const a = t.account;
  const partner = session.profile.role === "mechanic";
  const points = [
    { Icon: LogOut, text: a.pointSignedOut },
    { Icon: ShieldX, text: partner ? a.pointErasedPartner : a.pointErased },
    { Icon: FileText, text: a.pointKept },
    { Icon: RotateCcw, text: a.pointRestore },
  ];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-ink">{a.deleteTitle}</h1>
      {/* From lg: what happens on the left, the confirmation (or what blocks it) on the right. */}
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
          <p className="font-semibold text-ink">{a.deleteIntro}</p>
          <ul className="space-y-3">
            {points.map(({ Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-ink">
                <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </section>

        {block ? (
          <section role="status" className="space-y-3 rounded-(--radius-lg) border border-orange-500 bg-orange-50 p-4" data-testid="delete-blocked">
            <p className="flex items-start gap-3 text-ink">
              <Clock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-orange-700" />
              <span>
                {block.reason === "BALANCE_OPEN"
                  ? fmt(a.blockedBalance, { amount: formatINR(Math.abs(block.balancePaise), locale) })
                  : partner
                    ? a.blockedJob
                    : a.blockedBooking}
              </span>
            </p>
            <Link
              href={
                block.reason === "BALANCE_OPEN"
                  ? `/${locale}/contact`
                  : partner
                    ? `/${locale}/partner/jobs/${block.bookingId}`
                    : `/${locale}/app/bookings/${block.bookingId}`
              }
              prefetch={false}
              className="inline-flex min-h-11 items-center font-semibold text-navy-700 underline underline-offset-2"
            >
              {block.reason === "BALANCE_OPEN" ? a.contactSupport : partner ? a.openJob : a.openBooking}
            </Link>
          </section>
        ) : (
          <DeleteAccountForm
            locale={locale}
            t={a}
            errors={{ ACTIVE_BOOKING: t.errors.ACTIVE_BOOKING, BALANCE_OPEN: t.errors.BALANCE_OPEN, generic: t.errors.generic }}
          />
        )}
      </div>

      <Link href={backHref} prefetch={false} className="inline-flex min-h-11 items-center gap-2 font-semibold text-navy-700">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {a.back}
      </Link>
    </div>
  );
}
