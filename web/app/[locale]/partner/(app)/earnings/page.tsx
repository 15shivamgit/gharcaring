import { redirect } from "next/navigation";
import { Wallet } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { EmptyState } from "@/components/shared/empty-state";

export default async function PartnerEarningsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { inHouse } = await requireApprovedPartner(locale); // the layout checks too, but not on client-side moves between tabs
  if (inHouse) redirect(`/${locale}/partner`); // salaried: no earnings or ledger (ADR-028, P3-T15)
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.earningsTitle}</h1>
      <EmptyState icon={Wallet} title={t.common.comingSoon} body={t.partner.earningsEmpty} />
    </div>
  );
}
