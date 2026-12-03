import type { Metadata } from "next";
import { ChevronDown, MessageCircle, Phone } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { getCatalog } from "@/lib/catalog/cached";
import { getPublicSettings } from "@/lib/settings/cached";
import { formatPhoneDisplay, telHref, whatsappHref } from "@/lib/support/links";
import { formatINR } from "@/lib/utils/money";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.faq.title, description: t.faq.intro };
}

/**
 * FAQ (P2-T12): static, hi/en. Fees, warranty days and the late-cancel fee come live from the
 * catalog and app_settings (09 §1: numbers are never typed twice). Moves to the CMS in AC-T12.
 */
export default async function FaqPage() {
  const [t, locale, services, settings] = await Promise.all([getDictionary(), getLocale(), getCatalog(), getPublicSettings()]);
  const lowestFee = services.length ? Math.min(...services.map((s) => s.inspectionFeePaise)) : 0;
  const values = {
    fee: formatINR(lowestFee, locale),
    lateFee: formatINR(settings.lateCancelFeePaise, locale),
    warranty: settings.warrantyDays,
  };
  const sections = Object.entries(t.faq.sections).map(([key, section]) => ({
    key,
    title: section.title,
    items: Object.entries(section.items).map(([id, item]) => ({ id: `${key}-${id}`, q: item.q, a: fmt(item.a, values) })),
  }));
  const { phone, whatsapp, greeting } = settings.support;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: sections.flatMap((s) => s.items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } }))),
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-10 md:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\u003c") }} />
      <header className="space-y-2">
        <h1 className="text-3xl font-bold text-ink">{t.faq.title}</h1>
        <p className="text-lg text-ink-muted">{t.faq.intro}</p>
      </header>

      {sections.map((section) => (
        <section key={section.key} aria-labelledby={`faq-${section.key}`} className="space-y-3">
          <h2 id={`faq-${section.key}`} className="text-xl font-semibold">
            {section.title}
          </h2>
          <div className="divide-y divide-border rounded-[var(--radius-lg)] border border-border bg-surface">
            {section.items.map((item) => (
              <details key={item.id} id={item.id} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-700 transition-transform group-open:rotate-180" />
                </summary>
                <p className="px-4 pb-4 text-ink-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      ))}

      <section aria-labelledby="faq-help" className="space-y-3 rounded-[var(--radius-lg)] bg-navy-50 p-5">
        <h2 id="faq-help" className="text-lg font-semibold">
          {t.faq.stillNeedHelp}
        </h2>
        <p className="text-ink-muted">{phone || whatsapp ? t.faq.stillNeedHelpBody : t.help.noNumber}</p>
        <div className="flex flex-wrap gap-3">
          {phone ? (
            <a href={telHref(phone)} className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-navy-700 px-4 text-sm font-semibold text-white hover:bg-navy-900">
              <Phone aria-hidden="true" className="size-4" />
              {t.help.call} · <span className="tabular-nums">{formatPhoneDisplay(phone)}</span>
            </a>
          ) : null}
          {whatsapp ? (
            <a
              href={whatsappHref(whatsapp, greeting[locale])}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-green-700 px-4 text-sm font-semibold text-white hover:brightness-95"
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
