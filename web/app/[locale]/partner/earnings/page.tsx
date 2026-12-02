import { Wallet } from "lucide-react";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";

export default async function PartnerEarningsPage() {
  const t = await getDictionary();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.earningsTitle}</h1>
      <EmptyState icon={Wallet} title={t.common.comingSoon} body={t.partner.earningsEmpty} />
    </div>
  );
}
