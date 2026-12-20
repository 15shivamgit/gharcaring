"use client";

import { Suspense, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LOCALE_COOKIE, locales, type Locale } from "@/lib/i18n/config";
import { persistLocale } from "@/lib/i18n/persist-locale";
import { cn } from "@/lib/utils/cn";

const LABELS: Record<Locale, string> = { en: "EN", hi: "हिं" };
const NAMES: Record<Locale, string> = { en: "English", hi: "हिंदी" };

type ToggleProps = {
  current: Locale;
  label: string;
  remember?: boolean;
  persist?: (locale: Locale) => Promise<void>;
};

/**
 * Swaps the first path segment (`/en/...` ↔ `/hi/...`) and remembers the choice.
 * Inside the signed-in apps: `persist` also saves it on the profile, and `remember` keeps the
 * cookie in step with the language shown (e.g. after logging in on a new phone, P1-T06).
 *
 * The current path is request data on routes with unknown params (e.g. `/app/addresses/[id]`),
 * so with cacheComponents it must sit inside <Suspense>. The prerendered fallback links to the
 * other language's home until the real path is known.
 */
export function LanguageToggle(props: ToggleProps) {
  return (
    <Suspense fallback={<Toggle {...props} pathname={`/${props.current}`} />}>
      <ToggleWithPath {...props} />
    </Suspense>
  );
}

function ToggleWithPath(props: ToggleProps) {
  return <Toggle {...props} pathname={usePathname() ?? "/"} />;
}

function Toggle({ current, label, remember = false, persist, pathname }: ToggleProps & { pathname: string }) {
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
              "grid h-11 min-w-11 place-items-center rounded-sm px-2.5 transition-colors",
              active ? "bg-navy-700 text-on-strong" : "text-navy-700 hover:bg-navy-50",
              // Hindi on a page in another language: the phone's font, not the ~120 KB web font.
              loc === "hi" && current !== "hi" && "font-system",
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
