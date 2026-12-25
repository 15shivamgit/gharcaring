import type { Metadata } from "next";
import { seoAlternates } from "@/lib/seo/alternates";
import { ChevronDown, MessageCircle, Phone } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getPublicSettings } from "@/lib/settings/cached";
import { getFaqs } from "@/lib/cms/cached";
import { groupFaqs } from "@/lib/cms/faqs";
import { formatPhoneDisplay, telHref, whatsappHref } from "@/lib/support/links";
import { Markdown } from "@/components/cms/markdown";
import { jsonLdHtml } from "@/lib/utils/json-ld";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return { title: t.faq.title, description: t.faq.intro, alternates: seoAlternates(locale, "/faq") };
}

/**
 * FAQ (P2-T12; from the CMS since AC-T12): the published FAQs marked "FAQ page", grouped by
 * category (built-in questions while the CMS has none). Fees, warranty days and the late-cancel
 * fee are live tokens (09 §1: numbers are never typed twice).
 */
export default async function FaqPage() {
  const [t, locale, settings] = await Promise.all([getDictionary(), getLocale(), getPublicSettings()]);
  const sections = groupFaqs(await getFaqs("faq", locale)).map(({ category, items }) => ({ key: category, title: t.faq.sections[category].title, items }));
  const { phone, whatsapp, greeting } = settings.support;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.flatMap((s) => s.items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.text } }))),
  };

  return (
    <div className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-6 px-4 py-8 md:px-6 md:py-10 lg:grid-cols-2 lg:items-start lg:gap-x-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <header className="space-y-2 lg:col-span-2">
        <h1 className="text-3xl font-bold text-ink">{t.faq.title}</h1>
        <p className="max-w-3xl text-lg text-ink-muted">{t.faq.intro}</p>
      </header>

      {sections.map((section) => (
        <section key={section.key} aria-labelledby={`faq-${section.key}`} className="space-y-3">
          <h2 id={`faq-${section.key}`} className="text-xl font-semibold">
            {section.title}
          </h2>
          <div className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
            {section.items.map((item) => (
              <details key={item.id} id={item.id} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-700 transition-transform group-open:rotate-180" />
                </summary>
                <Markdown source={item.a} className="px-4 pb-4 text-ink-muted" />
              </details>
            ))}
          </div>
        </section>
      ))}

      <section aria-labelledby="faq-help" className="space-y-3 rounded-(--radius-lg) bg-navy-50 p-5 lg:col-span-2">
        <h2 id="faq-help" className="text-lg font-semibold">
          {t.faq.stillNeedHelp}
        </h2>
        <p className="text-ink-muted">{phone || whatsapp ? t.faq.stillNeedHelpBody : t.help.noNumber}</p>
        <div className="flex flex-wrap gap-3">
          {phone ? (
            <a href={telHref(phone)} className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-navy-700 px-4 text-sm font-semibold text-on-strong hover:brightness-90">
              <Phone aria-hidden="true" className="size-4" />
              {t.help.call} · <span className="tabular-nums">{formatPhoneDisplay(phone)}</span>
            </a>
          ) : null}
          {whatsapp ? (
            <a
              href={whatsappHref(whatsapp, greeting[locale])}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-green-700 px-4 text-sm font-semibold text-on-strong hover:brightness-95"
            >
              <MessageCircle aria-hidden="true" className="size-4" />
              {t.help.whatsapp}
            </a>
          ) : null}
        </div>
      </section>
    </div>
  );
}
