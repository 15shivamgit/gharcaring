import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { OnboardPartnerForm } from "@/components/admin/onboard-partner-form";
import { leadPrefill } from "@/lib/data/admin-leads";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ob.title} · ${t.admin.title}` };
}

/**
 * Assisted partner onboarding, on a phone during a visit (P3-T14, FR-D-14, 08-screens §1.5).
 * `?lead=<id>` (a partner enquiry's "Start partner onboarding", AC-T23) fills in the number and name.
 */
export default async function AdminOnboardPartnerPage({ searchParams }: PageProps<"/[locale]/admin/partners/new">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("partner.onboard_assisted", locale);
  const lead = typeof raw.lead === "string" ? await leadPrefill(session.actor, raw.lead) : undefined;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link href={`/${locale}/admin/partners`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.admin.ob.back}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.ob.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.ob.intro}</p>
      </div>
      <OnboardPartnerForm locale={locale} t={t.admin.ob} te={t.errors} initial={lead && { phone: lead.phone, fullName: lead.name, leadId: lead.leadId }} />
    </div>
  );
}
