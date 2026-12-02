import { User } from "lucide-react";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";

export default async function PartnerProfilePage() {
  const t = await getDictionary();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.partner.profileTitle}</h1>
      <EmptyState icon={User} title={t.common.comingSoon} body={t.partner.homeBody} />
    </div>
  );
}
