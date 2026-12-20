import Link from "next/link";
import type { ReactNode } from "react";
import { BadgeCheck, ChevronDown, ShieldCheck, Star, Wrench } from "lucide-react";
import type { HomeContent, TestimonialView } from "@/lib/cms/cached";
import type { FaqView } from "@/lib/cms/faqs";
import { fmt } from "@/lib/i18n/format";
import { Markdown } from "@/components/cms/markdown";
import type { HomeSection } from "@/lib/cms/home";
import { localized, type PublicService } from "@/lib/catalog/model";
import { CITIES } from "@/lib/catalog/cities";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formatINR } from "@/lib/utils/money";
import { ButtonLink } from "@/components/shared/button-link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { ServiceIcon } from "@/components/shared/service-icon";
import { HeroIllustration } from "@/components/marketing/hero-illustration";
import { HeroSlides } from "@/components/marketing/hero-slides";
import { PincodeCheck } from "@/components/marketing/pincode-check";
import type { SlideView } from "@/lib/cms/hero-slides";
import { HomeIcon } from "@/components/marketing/home-icon";

/*
 * The public home page's sections (AC-T10), in the order and with the texts from the CMS (code
 * defaults where nothing is published). Server Components only: no client JS is added.
 * Layout "trust & technician first": a two-column hero with the verified-technician card and
 * three facts, the services as a rate card on a full-width navy band, and the partner / app
 * calls side by side. Each section sets its own width so the band can run edge to edge.
 */

type Props = {
  content: HomeContent;
  services: PublicService[];
  faqs: FaqView[];
  testimonials: TestimonialView[];
  slides?: SlideView[];
  /** Settings → Bookings `warranty_days`; 0 leaves the warranty fact out. */
  warrantyDays?: number;
  locale: Locale;
  t: Messages;
};
type Text = Record<string, string>;
type Item = Record<string, string>;

const container = "mx-auto w-full max-w-280 px-4 md:px-6";
const eyebrowClass = "text-xs font-extrabold tracking-[0.14em] text-orange-700 uppercase";
const h2Class = "mt-1 text-2xl font-bold tracking-tight md:text-3xl";

/** The facts under the hero's buttons: real numbers only (catalogue, settings), never made-up counts. */
function heroFacts(services: PublicService[], warrantyDays: number, locale: Locale, t: Messages) {
  const facts: { value: string; label: string; tone?: "green" }[] = [];
  if (services.length) facts.push({ value: formatINR(Math.min(...services.map((s) => s.inspectionFeePaise)), locale), label: t.home.stats.fee });
  if (warrantyDays > 0) facts.push({ value: fmt(t.home.stats.warrantyValue, { n: warrantyDays }), label: t.home.stats.warranty });
  facts.push({ value: formatINR(0, locale), label: t.home.stats.hidden, tone: "green" });
  return facts;
}

function Hero({ data, content, services, warrantyDays, locale, t }: { data: Text; content: HomeContent; services: PublicService[]; warrantyDays: number; locale: Locale; t: Messages }) {
  const image = data.imageId ? content.media[data.imageId] : undefined;
  const facts = heroFacts(services, warrantyDays, locale, t);
  return (
    <section className={`${container} grid items-center gap-8 py-8 md:py-12 lg:grid-cols-12 lg:gap-10`}>
      <div className="flex flex-col gap-5 lg:col-span-6">
        <p className="inline-flex items-center gap-2 self-start rounded-full bg-green-50 px-3.5 py-1.5 text-xs font-semibold text-green-700">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          {data.eyebrow}
        </p>
        <h1 className="text-[2rem] leading-tight font-extrabold tracking-tight text-balance md:text-5xl md:leading-[1.1]">
          {data.title} <span className="text-orange-700">{data.accent}</span>
        </h1>
        <p className="max-w-prose text-lg text-pretty text-ink-muted">{data.body}</p>
        <div className="flex flex-wrap gap-3 pt-1">
          <ButtonLink href={`/${locale}#services`} variant="cta" size="lg">
            {data.cta}
          </ButtonLink>
          <ButtonLink href={`/${locale}#how-it-works`} variant="primary" size="lg">
            {t.nav.howItWorks}
          </ButtonLink>
        </div>
        <ul className="grid grid-cols-3 gap-3 border-t border-border pt-4" data-testid="hero-facts">
          {facts.map((f) => (
            <li key={f.label}>
              <p className={`text-xl font-extrabold tabular-nums sm:text-2xl ${f.tone === "green" ? "text-green-700" : "text-navy-700"}`}>{f.value}</p>
              <p className="text-xs leading-snug text-ink-muted">{f.label}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="relative lg:col-span-6">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed in the media library; served by /api/files
          <img
            src={`/api/files/${data.imageId}`}
            alt={locale === "hi" && image.altHi ? image.altHi : image.altEn}
            width={image.width}
            height={image.height}
            fetchPriority="high"
            className="h-64 w-full rounded-(--radius-xl) border border-border object-cover sm:h-72 lg:h-104"
          />
        ) : (
          <div className="grid h-64 place-items-center rounded-(--radius-xl) bg-navy-50 sm:h-72 lg:h-104 lg:pb-20">
            <HeroIllustration className="h-auto w-3/5 max-w-72" />
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-4 rounded-(--radius-lg) border border-border bg-surface p-4 shadow-(--shadow-card) lg:absolute lg:inset-x-5 lg:bottom-5 lg:mt-0">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-green-50 text-green-700">
              <BadgeCheck aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="leading-snug font-semibold">{t.home.heroCard.title}</p>
              <p className="text-xs leading-snug text-ink-muted">{t.home.heroCard.body}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">{t.home.heroCard.badge}</span>
        </div>
      </div>
    </section>
  );
}

/** The services as a rate card on a navy band: name, starting fee, what's checked, a book button. */
function ServicesBand({ text, services, locale, t }: { text: Text; services: PublicService[]; locale: Locale; t: Messages }) {
  return (
    <section id="services" className="scroll-mt-24 bg-navy-900 py-12 text-white md:py-16" data-section="featured_services">
      <div className={container}>
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-extrabold tracking-[0.14em] text-orange-500 uppercase">{text.eyebrow}</p>
            <h2 className={h2Class}>{text.title}</h2>
          </div>
          <p className="max-w-md text-sm text-white/80">{t.home.servicesNote}</p>
        </div>
        {services.length === 0 ? (
          <div className="rounded-(--radius-lg) bg-surface text-ink">
            <EmptyState icon={Wrench} title={t.services.emptyTitle} body={t.services.emptyBody} />
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 md:gap-6 lg:grid-cols-3" data-testid="home-services">
            {services.map((s) => {
              const name = localized(s.name, locale);
              return (
                <li key={s.slug}>
                  <Link
                    href={`/${locale}/services/${s.slug}`}
                    className="group flex h-full flex-col gap-4 rounded-(--radius-lg) border border-white/10 bg-surface p-5 text-ink transition-colors focus-visible:outline-white md:p-6"
                  >
                    <div className="flex items-start gap-3">
                      <ServiceIcon icon={s.icon} />
                      <h3 className="flex-1 pt-1 text-lg leading-snug font-bold">{name}</h3>
                      <span className="shrink-0 pt-1 font-bold text-green-700 tabular-nums">{fmt(t.common.from, { price: formatINR(s.inspectionFeePaise, locale) })}</span>
                    </div>
                    <p className="line-clamp-3 flex-1 text-sm text-ink-muted">{localized(s.description, locale)}</p>
                    <span className={buttonVariants({ variant: "cta", block: true, className: "group-hover:brightness-95" })}>{fmt(t.home.bookThis, { service: name })}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** Published testimonials (AC-T12): stars, the words, name and city, a photo when given. */
function Testimonials({ items, text, locale, t }: { items: TestimonialView[]; text: Text; locale: Locale; t: Messages }) {
  return (
    <section className={`${container} pb-12`} data-section="testimonials">
      <p className={eyebrowClass}>{text.eyebrow}</p>
      <h2 className={`${h2Class} mb-5`}>{text.title}</h2>
      <ul className="grid gap-4 md:grid-cols-3">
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
    <section className={`${container} pb-12`} data-section="faq_preview">
      <p className={eyebrowClass}>{text.eyebrow}</p>
      <h2 className={`${h2Class} mb-5`}>{text.title}</h2>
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

/** One partner / app card; two in a row share the width, so their button goes under the text until xl. */
function CtaCard({ type, text, paired, locale, t }: { type: "partner_cta" | "install_cta"; text: Text; paired: boolean; locale: Locale; t: Messages }) {
  const partner = type === "partner_cta";
  return (
    <section
      id={partner ? "partner" : "install"}
      className={`flex scroll-mt-24 flex-col items-start gap-4 rounded-(--radius-lg) border border-border bg-surface p-6 ${paired ? "xl:flex-row xl:items-center xl:justify-between" : "sm:flex-row sm:items-center sm:justify-between md:p-8"}`}
      data-section={type}
    >
      <div>
        <p className={`text-xs font-extrabold tracking-[0.14em] uppercase ${partner ? "text-green-700" : "text-orange-700"}`}>
          {partner ? t.home.partnerEyebrow : t.home.installEyebrow}
        </p>
        <h2 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">{text.title}</h2>
        <p className="mt-1 max-w-xl text-ink-muted">{text.body}</p>
      </div>
      <ButtonLink href={partner ? `/${locale}/partner` : `/${locale}/app`} variant={partner ? "primary" : "cta"} size="lg" className="shrink-0">
        {text.cta}
      </ButtonLink>
    </section>
  );
}

/** Every section but the partner / app cards, which HomeSections lays out in pairs. */
function section({ type, data }: HomeSection & { type: Exclude<HomeSection["type"], CtaSection["type"]> }, { content, services, faqs, testimonials, slides = [], warrantyDays = 0, locale, t }: Props): ReactNode {
  const text = data as Text;
  switch (type) {
    case "hero":
      // AC-T18: live slides take the hero's place; the block's headline stays the page's h1.
      return slides.length ? (
        <div key={type} className={container}>
          <HeroSlides slides={slides} heading={`${text.title} ${text.accent}`.trim()} t={t.home.slides} />
        </div>
      ) : (
        <Hero key={type} data={text} content={content} services={services} warrantyDays={warrantyDays} locale={locale} t={t} />
      );
    case "trust_badges":
      return (
        <ul key={type} className={`${container} grid grid-cols-2 gap-2 pb-10 lg:grid-cols-4`} data-section={type}>
          {(data.items as Item[]).map((item, i) => (
            <li key={i} className="flex items-center gap-2 rounded-(--radius-md) bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-700">
              <HomeIcon name={item.icon!} className="size-5 shrink-0" />
              {item.label}
            </li>
          ))}
        </ul>
      );
    case "featured_services":
      return <ServicesBand key={type} text={text} services={services} locale={locale} t={t} />;
    case "how_it_works":
      return (
        <section key={type} id="how-it-works" className={`${container} scroll-mt-24 py-12`} data-section={type}>
          <p className={eyebrowClass}>{text.eyebrow}</p>
          <h2 className={`${h2Class} mb-5`}>{text.title}</h2>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
        <div key={type} className={container}>
          <section className="mb-12 rounded-(--radius-xl) bg-navy-50 p-6 md:p-8" data-section={type}>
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
        </div>
      );
    case "testimonials":
      return testimonials.length ? <Testimonials key={type} items={testimonials} text={text} locale={locale} t={t} /> : null;
    case "faq_preview":
      return faqs.length ? <FaqPreview key={type} items={faqs} text={text} locale={locale} t={t} /> : null;
  }
}

type CtaSection = HomeSection & { type: "partner_cta" | "install_cta" };
const isCta = (s: HomeSection): s is CtaSection => s.type === "partner_cta" || s.type === "install_cta";

export function HomeSections(props: Props) {
  const out: ReactNode[] = [];
  const sections = props.content.sections;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    if (!isCta(s)) {
      out.push(section(s as Parameters<typeof section>[0], props));
      continue;
    }
    // A partner card and an app card next to each other in the CMS order sit side by side.
    const group = [s];
    while (group.length < 2 && sections[i + 1] && isCta(sections[i + 1]!)) group.push(sections[++i] as CtaSection);
    out.push(
      <div key={group.map((g) => g.type).join("+")} className={`${container} mb-14 grid gap-4 md:gap-6 ${group.length > 1 ? "md:grid-cols-2" : ""}`}>
        {group.map((g) => (
          <CtaCard key={g.type} type={g.type} text={g.data as Text} paired={group.length > 1} locale={props.locale} t={props.t} />
        ))}
      </div>,
    );
  }
  return <>{out}</>;
}
