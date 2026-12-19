import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope } from "@/lib/auth/permissions";
import { getLiveMap } from "@/lib/data/admin-live-map";
import { CITIES } from "@/lib/catalog/cities";
import { LiveMapBoard } from "@/components/admin/live-map-board";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.lm.title} · ${t.admin.title}` };
}

/** The admin live map (P5-T07, 07 §8): unfinished bookings and active technicians, polled while visible. */
export default async function AdminLiveMapPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("booking.assign", locale);
  const initial = await getLiveMap(session.actor);
  const scope = cityScope(session.actor);
  const cities = CITIES.filter((c) => !scope || scope.includes(c.en));
  const centre = (cities.find((c) => c.pilot) ?? cities[0] ?? CITIES[0]).centre;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.lm.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.lm.intro}</p>
      </div>
      <LiveMapBoard
        initial={initial}
        cities={cities.map((c) => ({ value: c.en, label: c[locale] }))}
        centre={centre}
        locale={locale}
        t={t.admin.lm}
        status={t.status}
        slots={t.slots}
      />
    </div>
  );
}
