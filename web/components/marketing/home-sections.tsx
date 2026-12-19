import Link from "next/link";
import { ChevronDown, Star } from "lucide-react";
import type { HomeContent, TestimonialView } from "@/lib/cms/cached";
import type { FaqView } from "@/lib/cms/faqs";
import { fmt } from "@/lib/i18n/format";
import { Markdown } from "@/components/cms/markdown";
import type { HomeSection } from "@/lib/cms/home";
import type { PublicService } from "@/lib/catalog/model";
import { CITIES } from "@/lib/catalog/cities";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { ButtonLink } from "@/components/shared/button-link";
import { HeroIllustration } from "@/components/marketing/hero-illustration";
import { HeroSlides } from "@/components/marketing/hero-slides";
import { PincodeCheck } from "@/components/marketing/pincode-check";
import type { SlideView } from "@/lib/cms/hero-slides";
import { ServiceGrid } from "@/components/marketing/service-grid";
import { HomeIcon } from "@/components/marketing/home-icon";

/*
 * The public home page's sections (AC-T10), in the order and with the texts from the CMS (code
 * defaults where nothing is published). Server Components only: no client JS is added.
 */

type Props = { content: HomeContent; services: PublicService[]; faqs: FaqView[]; testimonials: TestimonialView[]; slides?: SlideView[]; locale: Locale; t: Messages };
type Text = Record<string, string>;
type Item = Record<string, string>;

const eyebrowClass = "text-xs font-extrabold tracking-[0.14em] text-orange-700 uppercase";

function Hero({ data, content, locale, t }: { data: Text; content: HomeContent; locale: Locale; t: Messages }) {
  const image = data.imageId ? content.media[data.imageId] : undefined;
  return (
    <section className="mt-5 flex items-center justify-between gap-6 overflow-hidden rounded-(--radius-xl) bg-linear-to-br from-navy-900 to-navy-700 dark:to-navy-100 px-6 py-10 text-white md:mt-8 md:px-12 md:py-14">
      <div className="max-w-xl">
        <p className="text-xs font-extrabold tracking-[0.14em] text-orange-500 uppercase">{data.eyebrow}</p>
        <h1 className="mt-3 text-[2rem] leading-tight font-bold tracking-tight md:text-5xl">
          {data.title}
          <br />
          <span className="text-[#ffb45c]">{data.accent}</span>
        </h1>
        <p className="mt-4 max-w-md text-[#d6e2f0]">{data.body}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={`/${locale}#services`} variant="cta" size="lg">
            {data.cta}
          </ButtonLink>
          <ButtonLink href={`/${locale}#how-it-works`} variant="ghost" size="lg" className="text-white hover:bg-white/10">
            {t.nav.howItWorks}
          </ButtonLink>
        </div>
      </div>
      <div className="hidden shrink-0 sm:block">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed in the media library; served by /api/files
          <img
            src={`/api/files/${data.imageId}`}
            alt={locale === "hi" && image.altHi ? image.altHi : image.altEn}
            width={image.width}
            height={image.height}
            fetchPriority="high"
            className="h-auto max-h-72 w-auto max-w-80 rounded-(--radius-lg) object-cover"
          />
        ) : (
          <HeroIllustration />
        )}
      </div>
    </section>
  );
}

/** Published testimonials (AC-T12): stars, the words, name and city, a photo when given. */
function Testimonials({ items, text, locale, t }: { items: TestimonialView[]; text: Text; locale: Locale; t: Messages }) {
  return (
    <section className="pb-12" data-section="testimonials">
      <p className={eyebrowClass}>{text.eyebrow}</p>
      <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">{text.title}</h2>
      <ul className="grid gap-3 md:grid-cols-3">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-3 rounded-(--radius-lg) border border-border bg-surface p-5">
            <p className="flex gap-0.5 text-orange-500" aria-label={fmt(t.home.testimonialRating, { n: item.rating })} role="img">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} aria-hidden="true" className={n <= item.rating ? "size-4 fill-current" : "size-4 text-border"} />
              ))}
            </p>
            <blockquote className="flex-1 text-ink">“{item.text}”</blockquote>
            <div className="flex items-center gap-3">
              {item.photo ? (
                // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed in the media library; served by /api/files
                <img
                  src={`/api/files/${item.photo.id}`}
                  alt={locale === "hi" && item.photo.altHi ? item.photo.altHi : item.photo.altEn}
                  width={48}
                  height={48}
                  loading="lazy"
                  className="size-12 rounded-full object-cover"
                />
              ) : null}
              <p className="text-sm">
                <span className="font-semibold">{item.name}</span>
                {item.city ? <span className="text-ink-muted"> · {item.city}</span> : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** FAQs marked "Home" (AC-T12), with a link to the FAQ page. */
function FaqPreview({ items, text, locale, t }: { items: FaqView[]; text: Text; locale: Locale; t: Messages }) {
  return (
    <section className="pb-12" data-section="faq_preview">
      <p className={eyebrowClass}>{text.eyebrow}</p>
      <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">{text.title}</h2>
      <div className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
        {items.map((item) => (
          <details key={item.id} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden">
              {item.q}
              <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-700 transition-transform group-open:rotate-180" />
            </summary>
            <Markdown source={item.a} className="px-4 pb-4 text-ink-muted" />
          </details>
        ))}
      </div>
      <Link href={`/${locale}/faq`} className="mt-3 inline-block text-sm font-semibold text-navy-700 hover:underline">
        {t.home.faqAll}
      </Link>
    </section>
  );
}

function section({ type, data }: HomeSection, { content, services, faqs, testimonials, slides = [], locale, t }: Props) {
  const text = data as Text;
  switch (type) {
    case "hero":
      // AC-T18: live slides take the hero's place; the block's headline stays the page's h1.
      return slides.length ? (
        <HeroSlides key={type} slides={slides} heading={`${text.title} ${text.accent}`.trim()} t={t.home.slides} />
      ) : (
        <Hero key={type} data={text} content={content} locale={locale} t={t} />
      );
    case "trust_badges":
      return (
        <ul key={type} className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4" data-section={type}>
          {(data.items as Item[]).map((item, i) => (
            <li key={i} className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-700">
              <HomeIcon name={item.icon!} className="size-5 shrink-0" />
              {item.label}
            </li>
          ))}
        </ul>
      );
    case "featured_services":
      return (
        <section key={type} id="services" className="scroll-mt-24 py-12" data-section={type}>
          <p className={eyebrowClass}>{text.eyebrow}</p>
          <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">{text.title}</h2>
          <ServiceGrid services={services} t={t} locale={locale} />
        </section>
      );
    case "how_it_works":
      return (
        <section key={type} id="how-it-works" className="scroll-mt-24 pb-12" data-section={type}>
          <p className={eyebrowClass}>{text.eyebrow}</p>
          <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">{text.title}</h2>
          <ol className="grid gap-3 md:grid-cols-4">
            {(data.steps as Item[]).map((step, i) => (
              <li key={i} className="rounded-(--radius-lg) border border-border bg-surface p-5">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-full bg-navy-50 text-navy-700">
                    <HomeIcon name={step.icon!} className="size-5" />
                  </span>
                  <span className="text-sm font-bold text-ink-muted tabular-nums">0{i + 1}</span>
                </div>
                <h3 className="mt-3 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm text-ink-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      );
    case "cities":
      return (
        <section key={type} className="mb-12 rounded-(--radius-xl) bg-navy-50 p-6 md:p-8" data-section={type}>
          <p className={eyebrowClass}>{text.eyebrow}</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight">{text.title}</h2>
          <p className="mt-2 max-w-2xl text-ink-muted">{text.body}</p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {CITIES.map((c) => (
              <li
                key={c.key}
                className={
                  c.pilot
                    ? "rounded-full bg-navy-700 px-3 py-1.5 text-sm font-semibold text-on-strong"
                    : "rounded-full border border-navy-100 bg-surface px-3 py-1.5 text-sm font-medium text-navy-700"
                }
              >
                {c[locale]}
              </li>
            ))}
          </ul>
          <div className="mt-6 max-w-xl space-y-2">
            <h3 className="font-semibold">{t.pincode.title}</h3>
            <PincodeCheck bookHref={`/${locale}#services`} locale={locale} t={t.pincode} tl={t.leads} />
          </div>
        </section>
      );
    case "testimonials":
      return testimonials.length ? <Testimonials key={type} items={testimonials} text={text} locale={locale} t={t} /> : null;
    case "faq_preview":
      return faqs.length ? <FaqPreview key={type} items={faqs} text={text} locale={locale} t={t} /> : null;
    case "partner_cta":
    case "install_cta":
      return (
        <section
          key={type}
          id={type === "partner_cta" ? "partner" : "install"}
          className="mb-14 flex scroll-mt-24 flex-col items-start gap-4 rounded-(--radius-xl) border border-orange-500/40 bg-orange-50 p-6 md:flex-row md:items-center md:justify-between md:p-8"
          data-section={type}
        >
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{text.title}</h2>
            <p className="mt-1 max-w-xl text-ink-muted">{text.body}</p>
          </div>
          <ButtonLink href={type === "partner_cta" ? `/${locale}/partner` : `/${locale}/app`} variant="primary" size="lg">
            {text.cta}
          </ButtonLink>
        </section>
      );
  }
}

export function HomeSections(props: Props) {
  return <>{props.content.sections.map((s) => section(s, props))}</>;
}
