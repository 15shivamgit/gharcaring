import { Info } from "lucide-react";
import type { RateCardItem } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { formatINR } from "@/lib/utils/money";

/** "Common repairs & usual prices" (FR-C-23). Indicative ranges; the real price comes with the estimate. */
export function RateCard({
  items,
  t,
  locale,
  titleId = "rate-card-title",
}: {
  items: RateCardItem[];
  t: Messages;
  locale: Locale;
  /** The heading id; give another one when the card is on the page twice (one copy per breakpoint). */
  titleId?: string;
}) {
  const range = (item: RateCardItem) =>
    item.min_paise === item.max_paise
      ? formatINR(item.min_paise, locale)
      : `${formatINR(item.min_paise, locale)} – ${formatINR(item.max_paise, locale)}`;
  return (
    <section aria-labelledby={titleId} className="space-y-3">
      <h2 id={titleId} className="text-lg font-semibold">
        {t.services.ratesTitle}
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-ink-muted">{t.services.ratesEmpty}</p>
      ) : (
        <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
          {items.map((item) => (
            <li key={item.key} className="flex items-baseline justify-between gap-3 px-4 py-3">
              <span>
                <span className="block font-medium">{locale === "hi" ? item.hi : item.en}</span>
                <span className="text-xs text-ink-muted">{item.kind === "part" ? t.services.part : t.services.labour}</span>
              </span>
              <span className="font-semibold whitespace-nowrap tabular-nums">{range(item)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="flex gap-2 rounded-md bg-blue-50 p-3 text-sm text-ink">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-600" />
        {t.services.ratesNote}
      </p>
    </section>
  );
}
