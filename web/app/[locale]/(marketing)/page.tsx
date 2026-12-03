import {
  BadgeCheck,
  ClipboardCheck,
  IndianRupee,
  MapPinned,
  ShieldCheck,
  Star,
  UserCheck,
  CalendarCheck,
  type LucideIcon,
} from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { CITIES } from "@/lib/catalog/cities";
import { ButtonLink } from "@/components/shared/button-link";
import { HeroIllustration } from "@/components/marketing/hero-illustration";
import { ServiceGrid } from "@/components/marketing/service-grid";
import { getCatalog } from "@/lib/catalog/cached";

export default async function HomePage() {
  const [t, locale, services] = await Promise.all([getDictionary(), getLocale(), getCatalog()]);

  const steps: { key: keyof typeof t.home.steps; Icon: LucideIcon }[] = [
    { key: "book", Icon: CalendarCheck },
    { key: "assign", Icon: UserCheck },
    { key: "approve", Icon: ClipboardCheck },
    { key: "done", Icon: Star },
  ];

  const trust: { label: string; Icon: LucideIcon }[] = [
    { label: t.home.trust.verified, Icon: BadgeCheck },
    { label: t.home.trust.priceFirst, Icon: IndianRupee },
    { label: t.home.trust.otp, Icon: ShieldCheck },
    { label: t.home.trust.tracking, Icon: MapPinned },
  ];

  return (
    <div className="mx-auto max-w-[1120px] px-4 md:px-6">
      {/* Hero */}
      <section className="mt-5 flex items-center justify-between gap-6 overflow-hidden rounded-[var(--radius-xl)] bg-gradient-to-br from-navy-900 to-navy-700 px-6 py-10 text-white md:mt-8 md:px-12 md:py-14">
        <div className="max-w-xl">
          <p className="text-xs font-extrabold tracking-[0.14em] text-orange-500 uppercase">
            {t.home.eyebrow}
          </p>
          <h1 className="mt-3 text-[2rem] leading-tight font-bold tracking-tight md:text-5xl">
            {t.home.heroTitle}
            <br />
            <span className="text-[#ffb45c]">{t.home.heroTitleAccent}</span>
          </h1>
          <p className="mt-4 max-w-md text-[#d6e2f0]">{t.home.heroBody}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonLink href={`/${locale}#services`} variant="cta" size="lg">
              {t.common.bookService}
            </ButtonLink>
            <ButtonLink
              href={`/${locale}#how-it-works`}
              variant="ghost"
              size="lg"
              className="text-white hover:bg-white/10"
            >
              {t.nav.howItWorks}
            </ButtonLink>
          </div>
        </div>
        <div className="hidden shrink-0 sm:block">
          <HeroIllustration />
        </div>
      </section>

      {/* Trust strip */}
      <ul className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {trust.map(({ label, Icon }) => (
          <li
            key={label}
            className="flex items-center gap-2 rounded-[var(--radius-md)] bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-700"
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            {label}
          </li>
        ))}
      </ul>

      {/* Services */}
      <section id="services" className="scroll-mt-24 py-12">
        <p className="text-xs font-extrabold tracking-[0.14em] text-orange-700 uppercase">
          {t.home.servicesEyebrow}
        </p>
        <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">
          {t.home.servicesTitle}
        </h2>
        <ServiceGrid services={services} t={t} locale={locale} />
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-24 pb-12">
        <p className="text-xs font-extrabold tracking-[0.14em] text-orange-700 uppercase">
          {t.home.howEyebrow}
        </p>
        <h2 className="mt-1 mb-5 text-2xl font-bold tracking-tight md:text-3xl">{t.home.howTitle}</h2>
        <ol className="grid gap-3 md:grid-cols-4">
          {steps.map(({ key, Icon }, i) => (
            <li key={key} className="rounded-[var(--radius-lg)] border border-border bg-surface p-5">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-full bg-navy-50 text-navy-700">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <span className="text-sm font-bold text-ink-muted tabular-nums">0{i + 1}</span>
              </div>
              <h3 className="mt-3 text-lg font-semibold">{t.home.steps[key].title}</h3>
              <p className="mt-1 text-sm text-ink-muted">{t.home.steps[key].body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Cities */}
      <section className="mb-12 rounded-[var(--radius-xl)] bg-navy-50 p-6 md:p-8">
        <p className="text-xs font-extrabold tracking-[0.14em] text-orange-700 uppercase">
          {t.home.citiesEyebrow}
        </p>
        <h2 className="mt-1 text-2xl font-bold tracking-tight">{t.home.citiesTitle}</h2>
        <p className="mt-2 max-w-2xl text-ink-muted">{t.home.citiesBody}</p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {CITIES.map((c) => (
            <li
              key={c.key}
              className={
                c.pilot
                  ? "rounded-full bg-navy-700 px-3 py-1.5 text-sm font-semibold text-white"
                  : "rounded-full border border-navy-100 bg-surface px-3 py-1.5 text-sm font-medium text-navy-700"
              }
            >
              {c[locale]}
            </li>
          ))}
        </ul>
      </section>

      {/* Partner CTA */}
      <section
        id="partner"
        className="mb-14 flex scroll-mt-24 flex-col items-start gap-4 rounded-[var(--radius-xl)] border border-orange-500/40 bg-orange-50 p-6 md:flex-row md:items-center md:justify-between md:p-8"
      >
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t.home.partnerTitle}</h2>
          <p className="mt-1 max-w-xl text-ink-muted">{t.home.partnerBody}</p>
        </div>
        <ButtonLink href={`/${locale}/partner`} variant="primary" size="lg">
          {t.home.partnerCta}
        </ButtonLink>
      </section>
    </div>
  );
}
