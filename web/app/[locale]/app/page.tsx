import { CalendarPlus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { EmptyState } from "@/components/shared/empty-state";
import { ServiceGrid } from "@/components/marketing/service-grid";

export default async function CustomerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t.app.homeTitle}</h1>
      <EmptyState icon={CalendarPlus} title={t.common.comingSoon} body={t.app.homeBody} />
      <section>
        <h2 className="mb-3 text-lg font-semibold">{t.home.servicesTitle}</h2>
        <ServiceGrid t={t} locale={locale} />
      </section>
    </div>
  );
}
