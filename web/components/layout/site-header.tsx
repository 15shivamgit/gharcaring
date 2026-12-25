import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Logo } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { ButtonLink } from "@/components/shared/button-link";
import { ChevronDown } from "lucide-react";
import { getMenus, getTheme } from "@/lib/cms/cached";
import { MenuAnchor } from "./menu-link";

// Tablets (768–1023 px): tighter links and Login button; 16 px side padding up to 1279 px. The row
// keeps room to spare with Linux fonts too (CI measured -2 px at 768 and 5 px at 1024 before;
// services-directory.spec checks ≥ 8 px).
const navLink =
  "rounded-[10px] px-3 py-2 text-sm font-semibold whitespace-nowrap text-ink hover:bg-navy-50 hover:text-navy-700 md:max-lg:px-2";

export async function SiteHeader() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Website → Menus → Header (AC-T19); today's three links until one is published.
  // Logo picture: Website → Theme (AC-T20).
  const [{ header }, theme] = await Promise.all([getMenus(locale), getTheme()]);
  const labels = { newTab: t.nav.newTab, badge: t.nav.badge };

  return (
    // Solid background on purpose: backdrop-blur is expensive on low-end phones (guides/04).
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-2 px-4 sm:gap-3 md:h-18 xl:px-6">
        {/* Visible logo text is the accessible name — no aria-label needed. */}
        <Link href={`/${locale}`} className="shrink-0">
          {/* Phones and tablets: no tagline, so the header fits 360 px and the menu fits 768 px (the footer still shows it). */}
          <Logo tagline={t.common.tagline} markSrc={theme.logo} className="max-sm:[&_small]:hidden md:max-lg:[&_small]:hidden" />
        </Link>

        <nav aria-label={t.nav.mainNav} className="hidden items-center gap-1 md:flex lg:gap-3" data-testid="header-menu">
          {header.items.map((item) =>
            item.children.length ? (
              // Sub-items: a disclosure without JS; the item's own link comes first in it.
              <details key={item.id} className="group relative">
                <summary className={`${navLink} flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden`}>
                  {item.label}
                  <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <ul className="absolute start-0 top-full z-40 mt-1 min-w-48 space-y-0.5 rounded-(--radius-lg) border border-border bg-surface p-1.5 shadow-lg">
                  {[...(item.href ? [{ ...item, children: [] }] : []), ...item.children].map((child) => (
                    <li key={child.id}>
                      <MenuAnchor link={child} t={labels} className={`${navLink} block`} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <MenuAnchor key={item.id} link={item} t={labels} className={navLink} />
            ),
          )}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Phones: in the footer instead, so the header fits 360 px (guides/03 §2.1). */}
          <ColorModeToggle label={t.common.colorMode} className="hidden rounded-full sm:grid" />
          <LanguageToggle current={locale} label={t.language.label} />
          <ButtonLink href={`/${locale}/login`} prefetch={false} variant="ghost" size="sm" className="px-3 sm:px-4 md:max-lg:px-3">
            {t.common.login}
          </ButtonLink>
          {/* Tablets (768–1023 px) show the menu instead: both don't fit, and the page's own button is near. */}
          <ButtonLink
            href={`/${locale}/services`}
            prefetch={false}
            variant="cta"
            size="sm"
            className="hidden rounded-(--radius-md) px-5 sm:inline-flex md:hidden lg:inline-flex"
          >
            {t.common.bookService}
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
