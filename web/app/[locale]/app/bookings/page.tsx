import { ClipboardList } from "lucide-react";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";

export default async function BookingsPage() {
  const t = await getDictionary();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{t.app.bookingsTitle}</h1>
      <EmptyState icon={ClipboardList} title={t.common.comingSoon} body={t.app.bookingsEmpty} />
    </div>
  );
}
