import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Logo } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ButtonLink } from "@/components/shared/button-link";

const navLink =
  "rounded-[10px] px-3 py-2 text-sm font-medium text-ink-muted hover:bg-navy-50 hover:text-navy-700";

export async function SiteHeader() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);

  return (
    // Solid background on purpose: backdrop-blur is expensive on low-end phones (guides/04).
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-3 px-4 md:h-[72px] md:px-6">
        {/* Visible logo text is the accessible name — no aria-label needed. */}
        <Link href={`/${locale}`} className="shrink-0">
          <Logo tagline={t.common.tagline} />
        </Link>

        {/* Same-page anchors: no prefetch needed. */}
        <nav aria-label={t.nav.mainNav} className="hidden items-center gap-1 md:flex">
          <Link href={`/${locale}#services`} prefetch={false} className={navLink}>
            {t.nav.services}
          </Link>
          <Link href={`/${locale}#how-it-works`} prefetch={false} className={navLink}>
            {t.nav.howItWorks}
          </Link>
          <Link href={`/${locale}#partner`} prefetch={false} className={navLink}>
            {t.nav.becomePartner}
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <LanguageToggle current={locale} label={t.language.label} />
          <ButtonLink href={`/${locale}/login`} prefetch={false} variant="ghost" size="sm">
            {t.common.login}
          </ButtonLink>
          <ButtonLink
            href={`/${locale}#services`}
            prefetch={false}
            variant="cta"
            size="sm"
            className="hidden sm:inline-flex"
          >
            {t.common.bookService}
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
