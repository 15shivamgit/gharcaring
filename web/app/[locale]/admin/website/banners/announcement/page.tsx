import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { loadAnnouncementForAdmin } from "@/lib/data/announcement";
import { readTokenValues } from "@/lib/data/token-values";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { PromoTabs } from "@/components/admin/promo-tabs";
import { AnnouncementEditor } from "@/components/admin/announcement-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.announcement.title} · ${t.admin.title}` };
}

/** Website → Banners → Announcement bar (AC-T22, 09 §7.13): `cms.edit` to see, `cms.publish` to save (live at once). */
export default async function AdminAnnouncementPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [{ value, loaded }, values, en, hi] = await Promise.all([loadAnnouncementForAdmin(actor), readTokenValues(), loadMessages("en"), loadMessages("hi")]);
  const templates = {
    cities: { en: en.announcement.derived.cities, hi: hi.announcement.derived.cities },
    fee: { en: en.announcement.derived.fee, hi: hi.announcement.derived.fee },
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.announcement.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.announcement.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="banners" t={t.admin.websiteTabs} />
      <PromoTabs base={`/${locale}/admin/website/banners`} current="announcement" t={t.admin.promoTabs} />
      <AnnouncementEditor
        value={value}
        loaded={loaded}
        templates={templates}
        values={values}
        tokens={Object.entries(values[locale].labels).map(([name, label]) => ({ name, label }))}
        canSave={hasPermission(actor, "cms.publish")}
        t={t.admin.announcement}
        te={t.errors}
      />
    </div>
  );
}
