import { Check } from "lucide-react";
import { setLanguageAction } from "@/lib/actions/profile";
import { locales, type Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

const NAMES: Record<Locale, string> = { en: "English", hi: "हिंदी" };

/**
 * Language preference (P1-T06, FR-A-03): one tap saves it on the profile + cookie and reloads
 * the page in that language. Each button is a submit button of the same form.
 */
export function LanguageForm({ current, path, t }: { current: Locale; path: string; t: Messages["profile"] }) {
  return (
    <form action={setLanguageAction} className="grid grid-cols-2 gap-1 rounded-full bg-navy-50 p-1 sm:max-w-sm">
      <input type="hidden" name="path" value={path} />
      {locales.map((loc) => {
        const active = loc === current;
        return (
          <button
            key={loc}
            type="submit"
            name="preferredLocale"
            value={loc}
            lang={loc}
            aria-pressed={active}
            className={cn(
              "flex h-11 items-center justify-center gap-2 rounded-full font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700",
              active ? "bg-navy-700 text-on-strong shadow-(--shadow-card)" : "text-ink-muted hover:bg-navy-100 hover:text-ink",
            )}
          >
            {active ? <Check aria-hidden="true" className="size-5" /> : null}
            {NAMES[loc]}
            {active ? <span className="sr-only">({t.selected})</span> : null}
          </button>
        );
      })}
    </form>
  );
}
