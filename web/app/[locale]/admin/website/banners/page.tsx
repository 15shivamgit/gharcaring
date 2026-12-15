import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listBannersForAdmin } from "@/lib/data/banners";
import { readTokenValues } from "@/lib/data/token-values";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { BannerManager } from "@/components/admin/banner-manager";
import { PromoTabs } from "@/components/admin/promo-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.banners.title} · ${t.admin.title}` };
}

/**
 * Website → Banners (AC-T13, 09 §7.3, §7.5): banners for the website top, the customer app home,
 * the booking flow and the partner home, with cities and a time window. `cms.edit` (live changes
 * `cms.publish`).
 */
export default async function AdminBannersPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [banners, values] = await Promise.all([listBannersForAdmin(actor), readTokenValues()]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.banners.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.banners.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="banners" t={t.admin.websiteTabs} />
      <PromoTabs base={`/${locale}/admin/website/banners`} current="banners" t={t.admin.promoTabs} />
      <BannerManager
        banners={banners}
        values={values}
        tokens={Object.entries(values[locale].labels).map(([name, label]) => ({ name, label }))}
        canPublish={hasPermission(actor, "cms.publish")}
        locale={locale}
        t={t.admin.banners}
        tb={t.banners}
        te={t.errors}
      />
    </div>
  );
}
