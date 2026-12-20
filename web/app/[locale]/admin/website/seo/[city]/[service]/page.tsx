import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { loadMessages } from "@/lib/i18n/messages";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { fmt } from "@/lib/i18n/format";
import { getCatalogService } from "@/lib/catalog/cached";
import { cityOf } from "@/lib/cms/city-pages";
import { getCityPageForAdmin } from "@/lib/data/cms-city-pages";
import { formatINR } from "@/lib/utils/money";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { CityPageEditor } from "@/components/admin/city-page-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.seoPages.title} · ${t.admin.title}` };
}

/** Website → SEO & city pages → one city page (P8-T07 + AC-T14, 09 §7.3). `cms.edit`; publishing `cms.publish`. */
export default async function AdminCityPageEditor({ params }: PageProps<"/[locale]/admin/website/seo/[city]/[service]">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const { city: cityKey, service: slug } = await params;
  const city = cityOf(cityKey);
  const service = city ? await getCatalogService(slug) : null;
  if (!city || !service) notFound();
  const [row, en, hi] = await Promise.all([getCityPageForAdmin(actor, city.key, service.id), loadMessages("en"), loadMessages("hi")]);
  const s = t.admin.seoPages;
  const base = `/${locale}/admin/website`;
  const vars = (l: "en" | "hi") => ({ service: service.name[l] || service.name.en, city: city[l], fee: formatINR(service.inspectionFeePaise, l) });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <WebsiteTabs base={base} current="seo" t={t.admin.websiteTabs} />
      <Link href={`${base}/seo`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(s.editTitle, vars(locale))}</h1>
      <CityPageEditor
        city={city.key}
        serviceId={service.id}
        serviceSlug={service.slug}
        initial={row}
        defaults={{
          titleEn: fmt(en.cityPage.metaTitle, vars("en")),
          titleHi: fmt(hi.cityPage.metaTitle, vars("hi")),
          descriptionEn: fmt(en.cityPage.metaDescription, vars("en")),
          descriptionHi: fmt(hi.cityPage.metaDescription, vars("hi")),
        }}
        canPublish={hasPermission(actor, "cms.publish")}
        t={s}
        te={t.errors}
      />
    </div>
  );
}
