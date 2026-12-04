import { BriefcaseBusiness } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { EmptyState } from "@/components/shared/empty-state";

export default async function PartnerJobsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await requireApprovedPartner(locale); // the layout checks too, but not on client-side moves between tabs
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.jobsTitle}</h1>
      <EmptyState icon={BriefcaseBusiness} title={t.common.comingSoon} body={t.partner.jobsEmpty} />
    </div>
  );
}
