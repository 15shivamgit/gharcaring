import type { ScrapOfferView } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { gramsToKg } from "@/lib/scrap/rules";
import { formatINR } from "@/lib/utils/money";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";

/** "12.5 kg" / "3 pieces" in the reader's language. */
export function scrapQty(unit: "kg" | "piece", qty: number, t: Messages["scrap"]): string {
  return unit === "kg" ? fmt(t.qtyKg, { kg: gramsToKg(qty) }) : fmt(t.qtyPieces, { count: qty });
}

/** "₹14 / kg" / "₹50 / piece". */
export function scrapRate(unit: "kg" | "piece", ratePaise: number, locale: Locale, t: Messages["scrap"]): string {
  return fmt(unit === "kg" ? t.perKg : t.perPiece, { rate: formatINR(ratePaise, locale) });
}

/**
 * A scrap pickup's offer as both parties see it (P8-T18, 06 §16): each line (weight × rate =
 * amount), the partner's note and what the customer gets. Once paid it is the **pickup slip**:
 * how and when the customer was paid, with the booking ID.
 */
export function ScrapOfferCard({
  offer,
  code,
  locale,
  t,
  viewer = "customer",
}: {
  offer: ScrapOfferView;
  code: string;
  locale: Locale;
  t: Messages["scrap"];
  /** Whose screen: the wording speaks to the customer ("You get") or to the partner. */
  viewer?: "customer" | "partner";
}) {
  const paid = offer.paidAt !== null;
  const declined = offer.status === "declined";
  const partner = viewer === "partner";
  const badge = paid
    ? { label: t.statusPaid, className: "bg-green-50 text-green-700" }
    : {
        pending: { label: partner ? t.statusWaitingCustomer : t.statusPending, className: "bg-amber-100 text-amber-800" },
        accepted: { label: t.statusAccepted, className: "bg-green-50 text-green-700" },
        declined: { label: t.statusDeclined, className: "bg-red-50 text-red-600" },
      }[offer.status];

  return (
    <section
      aria-labelledby="scrap-title"
      className={cn("space-y-3 rounded-(--radius-lg) border bg-surface p-4", offer.status === "pending" ? "border-2 border-navy-700" : "border-border")}
      data-testid="scrap-offer"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="scrap-title" className="font-semibold">
          {paid ? t.slipTitle : t.offerTitle}
        </h2>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", badge.className)} data-testid="scrap-status">
          {badge.label}
        </span>
      </div>

      <ul className="divide-y divide-border">
        {offer.items.map((item) => (
          <li key={item.key} className="flex items-start justify-between gap-3 py-2" data-testid="scrap-line">
            <div className="min-w-0">
              <p className="font-medium">{item[locale] || item.en}</p>
              <p className="text-xs text-ink-muted tabular-nums">
                {scrapQty(item.unit, item.qty, t)} × {scrapRate(item.unit, item.rate_paise, locale, t)}
              </p>
            </div>
            <p className="font-semibold whitespace-nowrap tabular-nums">{formatINR(item.amount_paise, locale)}</p>
          </li>
        ))}
      </ul>

      {offer.note ? (
        <p className="rounded-md bg-navy-50 p-3 text-sm">
          <span className="font-semibold">{t.note}:</span> {offer.note}
        </p>
      ) : null}

      <div className="flex items-baseline justify-between border-t border-border pt-3 text-base">
        <p className="font-bold">{paid ? (partner ? t.paidToCustomer : t.paidTotal) : partner ? t.customerGets : t.youGet}</p>
        <p className={cn("font-bold tabular-nums", declined ? "text-ink-muted line-through" : "text-green-700")} data-testid="scrap-total">
          {formatINR(offer.totalPaise, locale)}
        </p>
      </div>

      {paid && offer.paidAt ? (
        <dl className="space-y-1 rounded-md bg-green-50 p-3 text-sm" data-testid="scrap-slip">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">{t.paidBy}</dt>
            <dd className="font-semibold">{offer.paidMethod === "cash" ? t.cash : t.upi}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">{t.paidOn}</dt>
            <dd className="font-semibold tabular-nums">{formatDateTimeIST(offer.paidAt, locale)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">{t.bookingId}</dt>
            <dd className="font-semibold tabular-nums">{code}</dd>
          </div>
        </dl>
      ) : offer.status === "accepted" ? (
        <p className="rounded-md bg-green-50 p-3 text-sm font-medium text-green-700">{fmt(partner ? t.acceptedNotePartner : t.acceptedNote, { amount: formatINR(offer.totalPaise, locale) })}</p>
      ) : declined ? (
        <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700">{partner ? t.declinedNotePartner : t.declinedNote}</p>
      ) : null}
    </section>
  );
}
