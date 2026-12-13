import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { listMediaOptions } from "@/lib/data/cms";
import { listLinkableReviews, listTestimonialsForAdmin } from "@/lib/data/cms-lists";
import { formatDateIST } from "@/lib/utils/dates";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { TestimonialManager } from "@/components/admin/testimonial-manager";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.testimonials.title} · ${t.admin.title}` };
}

/**
 * Website → Testimonials (AC-T12, 09 §7.3): real customers' words for the home page, typed in or
 * taken from a 4–5★ review, published only with consent. `cms.edit` (live changes `cms.publish`).
 */
export default async function AdminTestimonialsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [items, reviews, media] = await Promise.all([listTestimonialsForAdmin(actor), listLinkableReviews(actor), listMediaOptions(actor)]);
  const base = `/${locale}/admin/website`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{t.admin.testimonials.title}</h1>
        <p className="text-sm text-ink-muted">{t.admin.testimonials.intro}</p>
      </div>
      <WebsiteTabs base={base} current="testimonials" t={t.admin.websiteTabs} />
      <TestimonialManager
        items={items}
        reviews={reviews.map((r) => ({ id: r.id, rating: r.rating, comment: r.comment, service: locale === "hi" ? r.serviceHi : r.serviceEn, city: r.city, when: formatDateIST(r.at, locale) }))}
        media={media}
        libraryHref={`${base}/media`}
        canPublish={hasPermission(actor, "cms.publish")}
        locale={locale}
        t={t.admin.testimonials}
        te={t.errors}
      />
    </div>
  );
}
