import type { Metadata } from "next";
import { seoAlternates } from "@/lib/seo/alternates";
import Link from "next/link";
import { BadgeCheck, ClipboardList, Languages, MapPin } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { buttonVariants } from "@/components/ui/button";
import { LeadForm } from "@/components/leads/lead-form";
import { getPublicSettings } from "@/lib/settings/cached";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return { title: t.partnerLanding.title, description: t.partnerLanding.intro, alternates: seoAlternates(locale, "/become-a-partner") };
}

/**
 * Partner landing (08-screens §1.1): why join, "Register as a partner" (→ the partner app's login),
 * and for people not ready to register, a partner enquiry form (AC-T23 → Leads). While partner
 * sign-ups are paused (AC-T07) the button gives way to a note; the enquiry form stays.
 */
export default async function BecomeAPartnerPage() {
  const [t, locale, settings] = await Promise.all([getDictionary(), getLocale(), getPublicSettings()]);
  const p = t.partnerLanding;
  const benefits = [
    { Icon: MapPin, title: p.nearTitle, body: p.nearBody },
    { Icon: ClipboardList, title: p.knowTitle, body: p.knowBody },
    { Icon: BadgeCheck, title: p.signupTitle, body: p.signupBody },
    { Icon: Languages, title: p.languageTitle, body: p.languageBody },
  ];
  return (
    <div className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-6 px-4 py-6 md:px-6 md:py-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-8">
      <section className="space-y-4 lg:col-start-1">
        <h1 className="text-3xl font-bold text-ink">{p.title}</h1>
        <p className="max-w-3xl text-lg text-ink">{p.intro}</p>
        {settings.partnerSignupsOpen ? (
          <Link href={`/${locale}/partner`} className={buttonVariants({ variant: "cta", size: "lg" })}>
            {p.register}
          </Link>
        ) : (
          <p role="status" className="rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="partner-signups-paused">
            {p.paused}
          </p>
        )}
      </section>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-start-1 lg:grid-cols-1">
        {benefits.map(({ Icon, title, body }) => (
          <li key={title} className="flex gap-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <Icon aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-navy-700" />
            <div className="space-y-1">
              <h2 className="font-semibold">{title}</h2>
              <p className="text-sm text-ink-muted">{body}</p>
            </div>
          </li>
        ))}
      </ul>

      <section aria-labelledby="partner-enquiry-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 md:p-5 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <h2 id="partner-enquiry-title" className="text-2xl font-bold text-ink">
          {p.enquiryTitle}
        </h2>
        <p className="text-ink-muted">{p.enquiryBody}</p>
        <LeadForm form="partner" source="partner_page" locale={locale} t={t.leads} />
      </section>
    </div>
  );
}
