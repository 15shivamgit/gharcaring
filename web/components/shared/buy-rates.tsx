import { Info } from "lucide-react";
import type { PublicScrapRate, PublicService } from "@/lib/catalog/model";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { RateCard } from "@/components/shared/rate-card";

/** "We buy at" (P8-T18, 06 §16): a scrap pickup's buying rates, per kg or per piece. */
export function BuyRates({
  rates,
  t,
  locale,
  titleId = "buy-rates-title",
}: {
  rates: PublicScrapRate[];
  t: Messages;
  locale: Locale;
  /** The heading id; give another one when the list is on the page twice (one copy per breakpoint). */
  titleId?: string;
}) {
  return (
    <section aria-labelledby={titleId} className="space-y-3" data-testid="buy-rates">
      <h2 id={titleId} className="text-lg font-semibold">
        {t.scrap.weBuyAt}
      </h2>
      <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
        {rates.map((r) => (
          <li key={r.key} className="flex items-baseline justify-between gap-3 px-4 py-3">
            <span className="font-medium">{locale === "hi" ? r.hi : r.en}</span>
            <span className="font-semibold whitespace-nowrap text-green-700 tabular-nums">
              {fmt(r.unit === "kg" ? t.scrap.perKg : t.scrap.perPiece, { rate: formatINR(r.rate_paise, locale) })}
            </span>
          </li>
        ))}
      </ul>
      <p className="flex gap-2 rounded-md bg-blue-50 p-3 text-sm text-ink">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-600" />
        {t.scrap.weBuyAtIntro}
      </p>
    </section>
  );
}

/** The price list of a service page: the repair rate card, or the buying rates of a scrap pickup. */
export function ServiceRates({
  service,
  t,
  locale,
  titleId,
}: {
  service: Pick<PublicService, "kind" | "rateCard" | "buyRates">;
  t: Messages;
  locale: Locale;
  titleId?: string;
}) {
  return service.kind === "scrap" ? (
    <BuyRates rates={service.buyRates} t={t} locale={locale} titleId={titleId} />
  ) : (
    <RateCard items={service.rateCard} t={t} locale={locale} titleId={titleId} />
  );
}
