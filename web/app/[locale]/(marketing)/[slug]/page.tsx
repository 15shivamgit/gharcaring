import type { Metadata } from "next";
import { seoAlternates } from "@/lib/seo/alternates";
import { notFound } from "next/navigation";
import { getPage, getPublishedPageSlugs, getTokenValues } from "@/lib/cms/cached";
import { renderTemplate } from "@/lib/cms/tokens";
import { FIXED_PAGES, fixedPage, pageDefault } from "@/lib/cms/pages";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDateIST } from "@/lib/utils/dates";
import { Markdown } from "@/components/cms/markdown";

/*
 * Content pages from the CMS (AC-T11, 09 §7.3): About, Privacy, Terms, Refund policy, Partner
 * terms and custom pages, at /{locale}/{slug}. A fixed page shows its code default until its first
 * publish; an unknown slug is 404. Contact has its own route (it adds details, a form and stores).
 */

/**
 * An unlisted slug waits for the whole page instead of streaming the App Shell first, so an
 * unknown address answers a real 404 (not "Page not found" with 200), and a new custom page is
 * stored as static after its first visit.
 */
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  const fixed = FIXED_PAGES.filter((p) => p.slug !== "contact").map((p) => p.slug);
  return [...fixed, ...(await getPublishedPageSlugs())].map((slug) => ({ slug }));
}

/** The page in one language: published (or a draft in preview), else the fixed page's default. */
async function pageView(slug: string, locale: Locale, t: Messages) {
  if (slug === "contact") return null;
  const page = await getPage(slug, locale);
  if (page) return page;
  const fallback = pageDefault(slug, t);
  return fallback ? { ...fallback, type: fixedPage(slug)!.type, seoTitle: null, seoDescription: null, publishedAt: null } : null;
}

export async function generateMetadata({ params }: PageProps<"/[locale]/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const page = await pageView(slug, locale, t);
  if (!page) return {};
  return { title: page.seoTitle ?? page.title, ...(page.seoDescription ? { description: page.seoDescription } : {}), alternates: seoAlternates(locale, `/${slug}`) };
}

export default async function ContentPage({ params }: PageProps<"/[locale]/[slug]">) {
  const { slug } = await params;
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const page = await pageView(slug, locale, t);
  if (!page) notFound();
  // Live tokens (AC-T24): today's fees, days and contacts; a missing value shows nothing.
  const values = await getTokenValues(locale);
  return (
    <article className="mx-auto w-full max-w-7xl space-y-4 px-4 py-8 md:px-6 md:py-10" data-testid="content-page">
      <h1 className="text-3xl font-bold text-ink">{page.title}</h1>
      {page.type === "legal" && page.publishedAt ? (
        <p className="text-sm text-ink-muted" data-testid="last-updated">
          {fmt(t.legalPage.lastUpdated, { date: formatDateIST(page.publishedAt, locale) })}
        </p>
      ) : null}
      <Markdown source={renderTemplate(page.body, values)} className="max-w-3xl text-ink" />
    </article>
  );
}
