import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listHeroSlidesForAdmin } from "@/lib/data/hero-slides";
import { listMediaOptions } from "@/lib/data/cms";
import { readTokenValues } from "@/lib/data/token-values";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { HeroSlideManager } from "@/components/admin/hero-slide-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.slides.title} · ${t.admin.title}` };
}

/**
 * Website → Hero slides (AC-T18, 09 §7.3): the home hero's slides in their order (drag or Move up /
 * down), each with texts in both languages, desktop and phone images from the media library and a
 * time window. `cms.edit` (live changes `cms.publish`).
 */
export default async function AdminHeroSlidesPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [slides, media, values] = await Promise.all([listHeroSlidesForAdmin(actor), listMediaOptions(actor), readTokenValues()]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.slides.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.slides.intro}</p>
      </div>
      <WebsiteTabs base={`/${locale}/admin/website`} current="slides" t={t.admin.websiteTabs} />
      <HeroSlideManager
        slides={slides.map((s) => ({ ...s, startsAt: s.startsAt?.toISOString() ?? null, endsAt: s.endsAt?.toISOString() ?? null, updatedAt: s.updatedAt.toISOString() }))}
        media={media}
        values={values}
        tokens={Object.entries(values[locale].labels).map(([name, label]) => ({ name, label }))}
        canPublish={hasPermission(actor, "cms.publish")}
        locale={locale}
        t={t.admin.slides}
        te={t.errors}
      />
    </div>
  );
}
