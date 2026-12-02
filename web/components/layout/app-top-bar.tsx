import Link from "next/link";
import type { Locale } from "@/lib/i18n/config";
import { LogoMark } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { savePreferredLocaleAction } from "@/lib/actions/profile";

/**
 * 56 px top bar shared by the customer and partner apps. Switching language here is also
 * saved on the profile (FR-A-03).
 */
export function AppTopBar({
  homeHref,
  title,
  locale,
  languageLabel,
}: {
  homeHref: string;
  title: string;
  locale: Locale;
  languageLabel: string;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4 md:max-w-3xl">
        <Link href={homeHref} className="flex items-center gap-2 font-bold text-navy-700">
          <LogoMark className="size-8" />
          <span>{title}</span>
        </Link>
        <LanguageToggle current={locale} label={languageLabel} remember persist={savePreferredLocaleAction} />
      </div>
    </header>
  );
}
