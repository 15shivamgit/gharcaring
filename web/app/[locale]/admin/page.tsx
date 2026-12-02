import { LayoutDashboard } from "lucide-react";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";

export default async function AdminDashboardPage() {
  const t = await getDictionary();
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <h1 className="text-2xl font-bold">{t.admin.dashboard}</h1>
      <EmptyState icon={LayoutDashboard} title={t.common.comingSoon} body={t.admin.dashboardEmpty} />
    </div>
  );
}
