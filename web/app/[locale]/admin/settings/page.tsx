import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getSettingsForAdmin } from "@/lib/data/settings";
import { SettingsForm } from "@/components/admin/settings-form";
import { listActiveAreas } from "@/lib/data/areas";
import { hasPermission } from "@/lib/auth/permissions";
import { SETTINGS, settingPermission, type SettingKey } from "@/lib/settings/registry";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.set.title} · ${t.admin.title}` };
}

/** App settings (P4-T10, 08 `/admin/settings`; tabs and flags AC-T07): the registry keys this staff member may edit, by group. */
export default async function AdminSettingsPage({ searchParams }: PageProps<"/[locale]/admin/settings">) {
  const [t, locale, query] = await Promise.all([getDictionary(), getLocale(), searchParams]);
  const session = await requirePermission("settings.edit", locale);
  const [loaded, areas] = await Promise.all([getSettingsForAdmin(session.actor), listActiveAreas()]);
  const cities = [...new Set(areas.map((a) => a.city))].sort();
  const keys = (Object.keys(SETTINGS) as SettingKey[]).filter((key) => hasPermission(session.actor, settingPermission(key)));
  const s = t.admin.set;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>
      <SettingsForm loaded={loaded} t={s} slots={t.slots} te={t.errors} cities={cities} keys={keys} initialTab={typeof query.tab === "string" ? query.tab : undefined} />
    </div>
  );
}
