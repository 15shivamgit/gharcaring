"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LOCALE_COOKIE, locales, type Locale } from "@/lib/i18n/config";
import { persistLocale } from "@/lib/i18n/persist-locale";
import { cn } from "@/lib/utils/cn";

const LABELS: Record<Locale, string> = { en: "EN", hi: "हिं" };
const NAMES: Record<Locale, string> = { en: "English", hi: "हिंदी" };

/**
 * Swaps the first path segment (`/en/...` ↔ `/hi/...`) and remembers the choice.
 * Inside the signed-in apps: `persist` also saves it on the profile, and `remember` keeps the
 * cookie in step with the language shown (e.g. after logging in on a new phone, P1-T06).
 */
export function LanguageToggle({
  current,
  label,
  remember = false,
  persist,
}: {
  current: Locale;
  label: string;
  remember?: boolean;
  persist?: (locale: Locale) => Promise<void>;
}) {
  const pathname = usePathname() ?? "/";

  useEffect(() => {
    if (remember && !document.cookie.split("; ").includes(`${LOCALE_COOKIE}=${current}`)) {
      persistLocale(current);
    }
  }, [remember, current]);

  const hrefFor = (target: Locale) => {
    const parts = pathname.split("/");
    parts[1] = target;
    return parts.join("/") || `/${target}`;
  };

  return (
    <nav
      aria-label={label}
      className="inline-flex rounded-[10px] border border-border bg-surface p-0.5 text-sm font-semibold"
    >
      {locales.map((loc) => {
        const active = loc === current;
        return (
          <Link
            key={loc}
            href={hrefFor(loc)}
            hrefLang={loc}
            lang={loc}
            aria-current={active ? "true" : undefined}
            prefetch={false}
            onClick={() => {
              persistLocale(loc);
              if (persist && !active) void persist(loc).catch(() => {});
            }}
            className={cn(
              "grid h-9 min-w-11 place-items-center rounded-[8px] px-2.5 transition-colors",
              active ? "bg-navy-700 text-white" : "text-navy-700 hover:bg-navy-50",
            )}
          >
            {/* Accessible name starts with the visible text (WCAG 2.5.3 label-in-name). */}
            <span>
              {LABELS[loc]}
              <span className="sr-only"> {NAMES[loc]}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
