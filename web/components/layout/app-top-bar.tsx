import Link from "next/link";
import type { Locale } from "@/lib/i18n/config";
import { LogoMark, PartnerLogoMark } from "@/components/shared/logo";
import { LanguageToggle } from "@/components/shared/language-toggle";
import { ColorModeToggle } from "@/components/shared/color-mode-toggle";
import { savePreferredLocaleAction } from "@/lib/actions/profile";

/**
 * Top bar shared by the customer and partner apps (`partner` = the partner mark, P3-T12): 56 px,
 * 64 px from 768 px, where `nav` (the app's tabs) sits in the middle; on phones the same nav is the
 * fixed bottom bar. Switching language here is also saved on the profile (FR-A-03); light / dark
 * stays on the phone.
 */
export function AppTopBar({
  homeHref,
  title,
  locale,
  languageLabel,
  colorModeLabel,
  partner = false,
  nav,
}: {
  homeHref: string;
  title: string;
  locale: Locale;
  languageLabel: string;
  colorModeLabel: string;
  partner?: boolean;
  /** The app's tabs (BottomNav): fixed at the bottom on phones, in this bar from 768 px. */
  nav?: React.ReactNode;
}) {
  const Mark = partner ? PartnerLogoMark : LogoMark;
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 md:h-16 md:px-6">
        <div className="flex min-w-0 md:flex-1">
          <Link href={homeHref} className="flex min-w-0 items-center gap-2 font-bold text-navy-700">
            <Mark className="size-8 shrink-0" />
            {/* With large text the title gives way, so the language toggle stays on screen (P3-T12). */}
            <span className="truncate">{title}</span>
          </Link>
        </div>
        {nav}
        <div className="flex shrink-0 items-center justify-end gap-2 md:flex-1">
          <ColorModeToggle label={colorModeLabel} />
          <LanguageToggle current={locale} label={languageLabel} remember persist={savePreferredLocaleAction} />
        </div>
      </div>
    </header>
  );
}
