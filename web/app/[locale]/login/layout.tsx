import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { Logo } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { getTheme } from "@/lib/cms/cached";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Minimal shell for the login steps (08-screens §1.2). */
export default async function LoginLayout({ children }: LayoutProps<"/[locale]/login">) {
  const [t, locale, theme] = await Promise.all([getDictionary(), getLocale(), getTheme()]);
  return (
    <>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-3 px-4">
          <Link href={`/${locale}`} prefetch={false} className="shrink-0">
            <Logo tagline={t.common.tagline} markSrc={theme.logo} className="max-sm:[&_small]:hidden" />
          </Link>
          <div className="flex items-center gap-2">
            <ColorModeToggle label={t.common.colorMode} />
            <LanguageToggle current={locale} label={t.language.label} />
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 md:py-14">
        {children}
      </main>
    </>
  );
}
