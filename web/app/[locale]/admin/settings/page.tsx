import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getSettingsForAdmin } from "@/lib/data/settings";
import { SettingsForm } from "@/components/admin/settings-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.set.title} · ${t.admin.title}` };
}

/** App settings (P4-T10, 08 `/admin/settings`): every registry key, grouped, with validation. */
export default async function AdminSettingsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("settings.edit", locale);
  const loaded = await getSettingsForAdmin(session.actor);
  const s = t.admin.set;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>
      <SettingsForm loaded={loaded} t={s} slots={t.slots} te={t.errors} />
    </div>
  );
}
