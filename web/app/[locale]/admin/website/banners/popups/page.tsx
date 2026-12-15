import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listPopupsForAdmin } from "@/lib/data/popups";
import { listMediaOptions } from "@/lib/data/cms";
import { readTokenValues } from "@/lib/data/token-values";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { PromoTabs } from "@/components/admin/promo-tabs";
import { PopupManager } from "@/components/admin/popup-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.popups.heading} · ${t.admin.title}` };
}

/** Website → Banners → Popups (AC-T22, 09 §7.12): `cms.edit` (live changes `cms.publish`). */
export default async function AdminPopupsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [popups, media, values] = await Promise.all([listPopupsForAdmin(actor), listMediaOptions(actor), readTokenValues()]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.popups.heading}</h1>
        <p className="text-sm text-ink-muted">{t.admin.popups.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="banners" t={t.admin.websiteTabs} />
      <PromoTabs base={`/${locale}/admin/website/banners`} current="popups" t={t.admin.promoTabs} />
      <PopupManager
        popups={popups}
        media={media}
        values={values}
        tokens={Object.entries(values[locale].labels).map(([name, label]) => ({ name, label }))}
        canPublish={hasPermission(actor, "cms.publish")}
        locale={locale}
        t={t.admin.popups}
        te={t.errors}
      />
    </div>
  );
}
