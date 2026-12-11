import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getMyEarnings } from "@/lib/data/ledger";
import { parsePeriod } from "@/lib/partner/earnings";
import { EarningsView } from "@/components/partner/earnings-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.earningsTitle };
}

/**
 * Earnings (P7-T05, FR-M-14, 08 §1.4.1): balance with GharCare, today / week / month from the
 * ledger, the last 7 days, the period's jobs and payouts. `?period=` links, no client JS.
 */
export default async function PartnerEarningsPage({ searchParams }: PageProps<"/[locale]/partner/earnings">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // the layout checks too, but not on client-side moves between tabs
  if (session.inHouse) redirect(`/${locale}/partner`); // salaried: no earnings or ledger (ADR-028, P3-T15)
  const data = await getMyEarnings(session.actor, { period: parsePeriod(query.period) });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.earningsTitle}</h1>
      <EarningsView data={data} locale={locale} t={t} />
    </div>
  );
}
