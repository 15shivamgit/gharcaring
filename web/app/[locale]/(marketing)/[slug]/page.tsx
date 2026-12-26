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
import { Markdown, markdownOutline } from "@/components/cms/markdown";
import { ButtonLink } from "@/components/shared/button-link";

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
  const source = renderTemplate(page.body, values);
  // A long page (Privacy, Terms, ...) gets an "On this page" list of its main headings.
  const outline = markdownOutline(source, "section");
  const showOutline = outline.length >= 3;
  return (
    // Laptops: the text keeps a readable width; the right side holds the outline and a help card.
    <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-x-8 gap-y-6 px-4 py-6 md:px-6 md:py-8 lg:grid-cols-[minmax(0,48rem)_minmax(0,1fr)] lg:items-start">
      <article className="min-w-0 max-w-3xl space-y-4" data-testid="content-page">
        <h1 className="text-3xl font-bold text-ink">{page.title}</h1>
        {page.type === "legal" && page.publishedAt ? (
          <p className="text-sm text-ink-muted" data-testid="last-updated">
            {fmt(t.legalPage.lastUpdated, { date: formatDateIST(page.publishedAt, locale) })}
          </p>
        ) : null}
        <Markdown source={source} outlineId={showOutline ? "section" : undefined} className="text-ink" />
      </article>

      <aside className="flex w-full max-w-3xl flex-col gap-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:max-w-none">
        {showOutline ? (
          <nav aria-labelledby="on-this-page" className="hidden min-h-0 overflow-y-auto rounded-(--radius-lg) border border-border bg-surface p-4 lg:block">
            <h2 id="on-this-page" className="mb-2 text-sm font-semibold text-ink">
              {t.legalPage.onThisPage}
            </h2>
            <ol className="space-y-0.5 text-sm">
              {outline.map((item) => (
                <li key={item.id}>
                  <a href={`#${item.id}`} className="block rounded-md px-2 py-1 text-ink-muted hover:bg-navy-50 hover:text-ink">
                    {item.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <section aria-labelledby="page-help" className="shrink-0 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
          <div className="space-y-1">
            <h2 id="page-help" className="text-base font-bold text-ink">
              {t.legalPage.helpTitle}
            </h2>
            <p className="text-sm text-ink-muted">{t.legalPage.helpText}</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ButtonLink href={`/${locale}/services`} prefetch={false} variant="cta" size="sm">
              {t.common.bookService}
            </ButtonLink>
            <ButtonLink href={`/${locale}/contact`} prefetch={false} variant="outline" size="sm">
              {t.footer.contact}
            </ButtonLink>
          </div>
        </section>
      </aside>
    </div>
  );
}
