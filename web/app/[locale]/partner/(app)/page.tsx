import { Wrench } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { EmptyState } from "@/components/shared/empty-state";

/** Partner home (approved partners). The online switch and today's jobs arrive in P3-T06. */
export default async function PartnerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await requireApprovedPartner(locale);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.homeTitle}</h1>
      <EmptyState icon={Wrench} title={t.common.comingSoon} body={t.partner.homeBody} />
    </div>
  );
}
