import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, IndianRupee, MapPin, ShieldCheck } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { Logo } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { getSiteSettings, getTheme } from "@/lib/cms/cached";
import { CITIES } from "@/lib/catalog/cities";
import { mulish } from "@/lib/brand/fonts";

export const metadata: Metadata = { robots: { index: false, follow: false } };

const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * Shell for every sign-in step (08 §1.2, P8-T16 — the owner's "Auth 2: Split Navy Trust Panel"):
 * from 1024 px a navy trust panel on the left and the step on the warm canvas on the right; below
 * that the step comes first and the trust points follow, without the photo.
 */
export default async function LoginLayout({ children }: LayoutProps<"/[locale]/login">) {
  const [t, locale, theme] = await Promise.all([getDictionary(), getLocale(), getTheme()]);
  const site = await getSiteSettings(locale);
  const [first, ...others] = CITIES.map((c) => c[locale]);
  const points = [
    { icon: ShieldCheck, text: t.auth.trust.verified },
    { icon: IndianRupee, text: t.auth.trust.price },
    { icon: MapPin, text: fmt(t.auth.trust.cities, { first: first ?? "", rest: others.slice(0, 3).join(", ") }) },
  ];
  const contact = [site.hours, site.address].filter(Boolean).join(" · ");
  const logo = <Logo tagline={site.tagline} markSrc={theme.logo} className="text-white [&_small]:text-[#c1d0df]" />;

  return (
    <div className={`${mulish.variable} flex min-h-dvh flex-1 flex-col bg-canvas lg:grid lg:grid-cols-12`}>
      <aside
        className="order-2 flex flex-col gap-8 bg-navy-900 px-6 py-8 text-white sm:px-10 lg:sticky lg:top-0 lg:order-1 lg:col-span-5 lg:h-dvh lg:justify-between lg:gap-4 lg:overflow-hidden lg:px-12 lg:py-8"
        data-testid="login-trust"
      >
        <Link href={`/${locale}`} prefetch={false} className="hidden w-fit rounded-md lg:block">
          {logo}
        </Link>
        <div className="flex flex-col gap-5 lg:gap-4">
          {/* Only from 1024 px: below that the source doesn't match and the 1-pixel placeholder stays, so phones download nothing. */}
          <picture className="hidden lg:block">
            <source media="(min-width: 1024px)" srcSet="/images/login-technician-560.webp 560w, /images/login-technician-960.webp 960w" sizes="40vw" />
            {/* Two pre-sized WebP files; next/image would add a server round trip on Hostinger. */}
            <img
              src={TRANSPARENT_PIXEL}
              width={960}
              height={640}
              alt={t.auth.trust.photoAlt}
              decoding="async"
              className="h-[clamp(8rem,calc(100dvh-26rem),16rem)] w-full rounded-(--radius-lg) border border-white/20 object-cover object-top"
            />
          </picture>
          <h2 className="font-heading text-2xl leading-tight font-bold text-balance">{t.auth.trust.headline}</h2>
          <ul className="flex flex-col gap-3">
            {points.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-[#dbe6f2]">
                <Icon aria-hidden="true" className="size-5 shrink-0 text-[#ffb45c]" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        {contact ? <p className="text-xs text-[#c1d0df]">{contact}</p> : null}
      </aside>

      <div className="order-1 flex flex-1 flex-col lg:order-2 lg:col-span-7 lg:min-h-dvh">
        {/* Phones and tablets: the logo on a navy bar (the panel with it is below the form). */}
        <div className="bg-navy-900 px-4 py-3 sm:px-6 lg:hidden">
          <Link href={`/${locale}`} prefetch={false} className="block w-fit rounded-md">
            {logo}
          </Link>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-6 lg:px-12 lg:pt-6 short:pt-3">
          <Link
            href={`/${locale}`}
            prefetch={false}
            className="-ml-2 inline-flex h-11 items-center gap-2 rounded-md px-2 text-sm font-semibold text-navy-700 hover:bg-navy-50"
            data-testid="login-back-home"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {t.auth.backHome}
          </Link>
          <div className="flex items-center gap-2">
            <ColorModeToggle label={t.common.colorMode} className="rounded-full" />
            <LanguageToggle current={locale} label={t.language.label} />
          </div>
        </div>
        <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8 sm:px-6 lg:max-w-lg lg:py-6 short:py-3">
          {children}
        </main>
      </div>
    </div>
  );
}
