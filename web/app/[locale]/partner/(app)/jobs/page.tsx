import { BriefcaseBusiness } from "lucide-react";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";

export default async function PartnerJobsPage() {
  const t = await getDictionary();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.jobsTitle}</h1>
      <EmptyState icon={BriefcaseBusiness} title={t.common.comingSoon} body={t.partner.jobsEmpty} />
    </div>
  );
}
