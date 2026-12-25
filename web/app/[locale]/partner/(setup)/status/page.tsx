import type { Metadata } from "next";
import { AlertTriangle, Hourglass, MessageCircle, PauseCircle, Pencil, Phone } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { getPublicSettings } from "@/lib/settings/cached";
import { telHref, whatsappHref } from "@/lib/support/links";
import { statusScreenApplication } from "@/lib/mechanics/partner-routing";
import { ButtonLink } from "@/components/shared/button-link";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { DeleteAccountLink } from "@/components/account/delete-account-link";
import { RefreshOnReturn } from "@/components/partner/refresh-on-return";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.status.title };
}

/**
 * Application status (P3-T04, FR-M-04, 08-screens §1.4): under review (what happens next and
 * the usual time), rejected (the reason, what to redo, edit & resubmit) or suspended (contact
 * support). Draft and approved partners are sent to the wizard / home.
 */
export default async function PartnerStatusPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const application = await statusScreenApplication(locale); // session first: keeps the build away from the DB
  const settings = await getPublicSettings();
  const s = t.partner.status;
  const onb = t.partner.onb;
  const { phone, whatsapp } = settings.support;

  const redo = application.documents
    .filter((d) => d.status === "rejected")
    .map((d) => (d.docType === "certificate" ? onb.certificateTitle : onb.missing[d.docType]));
  const days = settings.partnerReviewDays;

  return (
    // Wide screens: the status on the left; help, sign out and delete in a side column.
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-6 lg:space-y-0">
      <RefreshOnReturn />

      {application.status === "pending_review" ? (
        <section className="space-y-5" data-testid="status-pending">
          <Heading icon={<Hourglass aria-hidden="true" className="size-7 text-navy-700" />} tone="bg-navy-50" title={s.pendingTitle} body={s.pendingBody} />
          <div className="space-y-3 rounded-(--radius-lg) border-2 border-border bg-surface p-4">
            <h2 className="text-lg font-bold">{s.nextTitle}</h2>
            <ol className="space-y-3">
              {[s.next1, s.next2, s.next3].map((step, i) => (
                <li key={i} className="flex gap-3">
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-navy-700 text-sm font-bold text-on-strong">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
            <p className="font-semibold text-navy-700" data-testid="usual-time">
              {days === 1 ? s.usualTimeOne : fmt(s.usualTimeMany, { days })}
            </p>
          </div>
        </section>
      ) : application.status === "rejected" ? (
        <section className="space-y-5" data-testid="status-rejected">
          <Heading icon={<AlertTriangle aria-hidden="true" className="size-7 text-amber-800" />} tone="bg-amber-100" title={s.rejectedTitle} body={s.rejectedBody} />
          {application.rejectionReason ? (
            <div className="space-y-1 rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4 text-amber-800">
              <p className="text-sm font-bold">{s.reasonLabel}</p>
              <p className="text-base">{application.rejectionReason}</p>
            </div>
          ) : null}
          {redo.length ? (
            <div className="space-y-2 rounded-(--radius-lg) border-2 border-border bg-surface p-4">
              <p className="font-bold">{s.redoTitle}</p>
              <ul className="list-disc space-y-1 pl-5">
                {redo.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <ButtonLink href={`/${locale}/partner/onboarding`} variant="cta" block className="h-14 text-lg">
            <Pencil aria-hidden="true" />
            {s.editResubmit}
          </ButtonLink>
        </section>
      ) : (
        <section className="space-y-5" data-testid="status-suspended">
          <Heading icon={<PauseCircle aria-hidden="true" className="size-7 text-red-600" />} tone="bg-red-50" title={s.suspendedTitle} body={s.suspendedBody} />
        </section>
      )}

      <div className="space-y-6">
        {phone || whatsapp ? (
          <section aria-labelledby="status-help" className="space-y-3 rounded-(--radius-lg) border-2 border-border bg-surface p-4">
            <h2 id="status-help" className="text-lg font-bold">
              {s.helpTitle}
            </h2>
            <p className="text-ink-muted">{s.helpBody}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {phone ? (
                <a href={telHref(phone)} className={cn(buttonVariants({ variant: "primary", block: true }))}>
                  <Phone aria-hidden="true" />
                  {t.help.call}
                </a>
              ) : null}
              {whatsapp ? (
                <a href={whatsappHref(whatsapp, s.whatsappMessage)} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline", block: true }))}>
                  <MessageCircle aria-hidden="true" />
                  {t.help.whatsapp}
                </a>
              ) : null}
            </div>
          </section>
        ) : null}

        <SignOutButton locale={locale} label={t.profile.signOut} variant="ghost" block />
        <DeleteAccountLink href={`/${locale}/partner/delete-account`} label={t.account.deleteLink} />
      </div>
    </div>
  );
}

function Heading({ icon, tone, title, body }: { icon: React.ReactNode; tone: string; title: string; body: string }) {
  return (
    <header className="space-y-3">
      <span className={cn("grid size-14 place-items-center rounded-full", tone)}>{icon}</span>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="max-w-prose text-base text-ink-muted">{body}</p>
    </header>
  );
}
