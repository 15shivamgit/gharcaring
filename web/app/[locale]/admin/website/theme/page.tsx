import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listMediaOptions } from "@/lib/data/cms";
import { loadThemeForAdmin } from "@/lib/data/theme";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { ThemeForm } from "@/components/admin/theme-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.theme.title} · ${t.admin.title}` };
}

/**
 * Website → Theme (AC-T20, 09 §7.9): colour preset, festive accent, logo and app icon. Viewing
 * needs `cms.edit`; saving (live at once) `cms.publish`.
 */
export default async function AdminThemePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [{ theme, loaded }, media] = await Promise.all([loadThemeForAdmin(actor), listMediaOptions(actor)]);
  const base = `/${locale}/admin/website`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.theme.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.theme.intro}</p>
      </div>
      <WebsiteTabs base={base} current="theme" t={t.admin.websiteTabs} />
      <ThemeForm theme={theme} loaded={loaded} media={media} canSave={hasPermission(actor, "cms.publish")} settingsHref={`${base}/settings`} t={t.admin.theme} te={t.errors} />
    </div>
  );
}
