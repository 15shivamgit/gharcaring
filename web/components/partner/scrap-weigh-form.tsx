"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Loader2, Send } from "lucide-react";
import type { PublicScrapRate } from "@/lib/catalog/model";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { submitScrapOfferAction } from "@/lib/actions/partner-jobs";
import { amountFor, gramsToKg, kgToGrams, SCRAP_NOTE_MAX, validQty } from "@/lib/scrap/rules";
import { formatINR } from "@/lib/utils/money";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];

/** The box's text → grams (kg) or pieces; "" = not taken; NaN = not a valid quantity. */
function qtyOf(rate: PublicScrapRate, text: string): number | null {
  if (!text.trim()) return null;
  const qty = rate.unit === "kg" ? kgToGrams(text) : /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : null;
  return qty !== null && validQty(rate.unit, qty) ? qty : Number.NaN;
}

/**
 * Weigh & pay, step 1 (P8-T18, 06 §16): a quantity box per buying rate (kg with up to 3 decimals,
 * or pieces), the line amounts and what the customer gets, live — the same arithmetic as the
 * server, which works the amounts out again from the rates. Send → back to the job.
 */
export function ScrapWeighForm({
  bookingId,
  rates,
  previous,
  locale,
  t,
  te,
}: {
  bookingId: string;
  rates: PublicScrapRate[];
  /** After a revision: the previous offer's quantities by rate key, and its note. */
  previous: { qty: Record<string, number>; note: string | null } | null;
  locale: Locale;
  t: Messages["scrap"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline();
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      rates.map((r) => {
        const q = previous?.qty[r.key];
        return [r.key, q === undefined ? "" : r.unit === "kg" ? gramsToKg(q) : String(q)];
      }),
    ),
  );
  const [note, setNote] = useState(previous?.note ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const lines = rates.map((rate) => ({ rate, qty: qtyOf(rate, text[rate.key]!) }));
  const bad = lines.some((l) => l.qty !== null && Number.isNaN(l.qty));
  const taken = lines.filter((l): l is { rate: PublicScrapRate; qty: number } => l.qty !== null && !Number.isNaN(l.qty));
  const total = taken.reduce((sum, l) => sum + amountFor(l.rate.unit, l.rate.rate_paise, l.qty), 0);

  function send() {
    if (sending.current) return;
    if (bad) return setProblem(t.badQty);
    if (taken.length === 0) return setProblem(t.enterOne);
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await submitScrapOfferAction(bookingId, { items: taken.map((l) => ({ key: l.rate.key, qty: l.qty })), note });
        if (result.ok) {
          router.push(`/${locale}/partner/jobs/${bookingId}`);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh();
        setProblem(te[(result.code in te ? result.code : "generic") as ErrorKey]);
      } catch {
        setProblem(te[navigator.onLine ? "generic" : "network"]);
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    // Wide screens: the rates on the left, the note and total on the right (it stays in view while scrolling).
    // Phones: both columns are `contents`, one list, and the total bar sticks over the whole form.
    <form
      className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <div className="contents lg:flex lg:flex-col lg:gap-4">
        <p className="text-sm text-ink-muted">{t.weighIntro}</p>
        <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
          {lines.map(({ rate, qty }) => {
            const id = `qty-${rate.key}`;
            const name = rate[locale] || rate.en;
            const invalid = qty !== null && Number.isNaN(qty);
            return (
              <li key={rate.key} className="flex flex-wrap items-center gap-3 p-3" data-testid="weigh-row">
                <div className="min-w-32 flex-1">
                  <label htmlFor={id} className="font-medium">
                    {name}
                  </label>
                  <p className="text-xs text-ink-muted tabular-nums">{fmt(rate.unit === "kg" ? t.perKg : t.perPiece, { rate: formatINR(rate.rate_paise, locale) })}</p>
                </div>
                <input
                  id={id}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={fmt(rate.unit === "kg" ? t.kgLabel : t.piecesLabel, { name })}
                  aria-invalid={invalid || undefined}
                  value={text[rate.key]}
                  onChange={(e) => setText((prev) => ({ ...prev, [rate.key]: e.target.value }))}
                  placeholder={rate.unit === "kg" ? "0.0" : "0"}
                  className="h-12 w-24 rounded-md border border-border bg-surface px-3 text-right text-base tabular-nums focus:border-navy-700 aria-invalid:border-red-600"
                />
                <span className="w-10 text-sm text-ink-muted">{rate.unit === "kg" ? t.unitKg : t.unitPiece}</span>
                <span className="w-20 text-right font-semibold tabular-nums">
                  {qty !== null && !Number.isNaN(qty) ? formatINR(amountFor(rate.unit, rate.rate_paise, qty), locale) : "—"}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="contents lg:sticky lg:top-20 lg:flex lg:flex-col lg:gap-4">
        <div className="space-y-1.5">
          <label htmlFor="scrap-note" className="text-sm font-semibold">
            {t.noteLabel}
          </label>
          <textarea
            id="scrap-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={SCRAP_NOTE_MAX}
            rows={2}
            className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700"
          />
        </div>

        <div className="sticky bottom-20 z-10 -mx-4 space-y-3 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border">
          <p className="flex items-baseline justify-between text-base">
            <span className="font-semibold">{t.customerGets}</span>
            <span className="text-xl font-bold text-green-700 tabular-nums" data-testid="weigh-total">
              {formatINR(total, locale)}
            </span>
          </p>
          {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
          <Button type="submit" variant="cta" size="lg" block disabled={!hydrated || pending || offline} data-testid="weigh-send">
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
            {t.send}
          </Button>
        </div>
      </div>
    </form>
  );
}
