import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listCmsSettingRows, listMediaOptions } from "@/lib/data/cms";
import { mergeSiteSettings, siteSettingDefaults } from "@/lib/cms/site-settings";
import { SiteSettingsForm } from "@/components/admin/site-settings-form";
import { WebsiteTabs } from "@/components/admin/website-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.siteSettings.title} · ${t.admin.title}` };
}

/**
 * Website → Site settings (AC-T10, 09 §7.1): the saved values over today's texts, with each
 * group's lock. Viewing needs `cms.edit`; saving (live at once) `cms.publish`.
 */
export default async function AdminSiteSettingsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [rows, media, en, hi] = await Promise.all([listCmsSettingRows(actor), listMediaOptions(actor), loadMessages("en"), loadMessages("hi")]);
  const initial = mergeSiteSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])), siteSettingDefaults(en, hi));
  const loaded = Object.fromEntries(rows.map((r) => [r.key, r.updatedAt.toISOString()]));
  const s = t.admin.siteSettings;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="settings" t={t.admin.websiteTabs} />
      <SiteSettingsForm initial={initial} loaded={loaded} media={media} canSave={hasPermission(actor, "cms.publish")} t={s} te={t.errors} />
    </div>
  );
}
