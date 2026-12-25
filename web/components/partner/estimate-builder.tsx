"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { AlertTriangle, Loader2, Plus, Send, Trash2 } from "lucide-react";
import type { EstimateItem, RateCardItem } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { ESTIMATE_ITEM_MAX_PAISE, ESTIMATE_ITEM_NAME_MAX, ESTIMATE_MAX_ITEMS, ESTIMATE_NOTE_MAX } from "@/lib/bookings/job-rules";
import { submitEstimateAction } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type Kind = "part" | "labour";
type Row = { uid: string; kind: Kind; name: string; rupees: string; key: string | null; min: number | null; max: number | null };
type ErrorKey = keyof Messages["errors"];

const MAX_RUPEES = ESTIMATE_ITEM_MAX_PAISE / 100;

/** Whole rupees typed in the box → paise, or null when empty / out of range. */
function paiseOf(rupees: string): number | null {
  if (!/^\d+$/.test(rupees)) return null;
  const n = Number(rupees);
  return n <= MAX_RUPEES ? n * 100 : null;
}

const range = (min: number, max: number, locale: Locale) =>
  min === max ? formatINR(min, locale) : `${formatINR(min, locale)} – ${formatINR(max, locale)}`;

/**
 * Estimate builder (P3-T09, FR-M-12, 06 §6). Quick picks from the service's rate card (with the
 * usual range) plus custom lines; whole-rupee prices; a warning on prices above the usual max;
 * live totals; optional note. The server recomputes the total and the "above range" marks.
 */
export function EstimateBuilder({
  bookingId,
  rateCard,
  feePaise,
  plan = false,
  previous,
  locale,
  t,
  tEstimate,
  te,
}: {
  bookingId: string;
  rateCard: RateCardItem[];
  feePaise: number;
  /** A plan visit (P9-T09): "No visit fee (plan)" instead of "With ₹0 inspection fee". */
  plan?: boolean;
  /** The last estimate's lines and note, to start from after a revision. */
  previous: { items: EstimateItem[]; note: string | null } | null;
  locale: Locale;
  t: Messages["partner"]["estimate"];
  tEstimate: Messages["estimate"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const label = (r: RateCardItem) => (locale === "hi" ? r.hi : r.en);
  const [rows, setRows] = useState<Row[]>(() =>
    (previous?.items ?? []).map((item, i) => {
      const rate = item.key ? rateCard.find((r) => r.key === item.key) : undefined;
      return {
        uid: `p${i}`,
        kind: item.kind,
        name: rate ? label(rate) : item.name,
        rupees: String(Math.round(item.amount_paise / 100)),
        key: rate?.key ?? null,
        min: rate?.min_paise ?? null,
        max: rate?.max_paise ?? null,
      };
    }),
  );
  const [seq, setSeq] = useState(0);
  const [note, setNote] = useState(previous?.note ?? "");
  const focusNext = useRef<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // A new line puts the cursor where the mechanic types next (once, right after it is added).
  useEffect(() => {
    const uid = focusNext.current;
    if (!uid) return;
    focusNext.current = null;
    const row = rows.find((r) => r.uid === uid);
    document.getElementById(`${uid}-${row?.key ? "price" : "name"}`)?.focus();
  });

  const full = rows.length >= ESTIMATE_MAX_ITEMS;

  function add(row: Omit<Row, "uid">) {
    if (full) return;
    const uid = `n${seq}`;
    setSeq(seq + 1);
    setRows([...rows, { ...row, uid }]);
    focusNext.current = uid;
    setProblem(null);
  }

  function update(uid: string, patch: Partial<Row>) {
    setRows(rows.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  }

  const nameBad = (r: Row) => r.name.trim() === "";
  const priceBad = (r: Row) => paiseOf(r.rupees) === null;
  const totalPaise = rows.reduce((sum, r) => sum + (paiseOf(r.rupees) ?? 0), 0);

  function send() {
    setChecked(true);
    if (rows.length === 0) return setProblem(t.empty);
    if (rows.some(nameBad)) return setProblem(t.nameMissing);
    if (rows.some(priceBad)) return setProblem(fmt(t.priceMissing, { max: formatINR(ESTIMATE_ITEM_MAX_PAISE, locale) }));
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await submitEstimateAction(bookingId, {
          items: rows.map((r) => ({ kind: r.kind, name: r.name, amountPaise: paiseOf(r.rupees), rateKey: r.key })),
          note,
        });
        if (result.ok) {
          router.push(`/${locale}/partner/jobs/${bookingId}`);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh(); // the page sends us back to the job
        setProblem(te[(result.code in te ? result.code : "generic") as ErrorKey]);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    // Wide screens: quick picks on the left, the items, note and total on the right. Phones: one list (the right
    // column is `contents`), so the total bar sticks over the whole form.
    <div className={cn("flex flex-col gap-6", rateCard.length > 0 ? "lg:grid lg:grid-cols-2 lg:items-start" : "lg:max-w-3xl")}>
      {rateCard.length > 0 ? (
        <section aria-labelledby="quick-title" className="space-y-2">
          <h2 id="quick-title" className="font-semibold">
            {t.quickTitle}
          </h2>
          <p className="text-sm text-ink-muted">{t.quickHint}</p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {rateCard.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  disabled={full}
                  onClick={() => add({ kind: r.kind, name: label(r), rupees: "", key: r.key, min: r.min_paise, max: r.max_paise })}
                  className="flex min-h-14 w-full items-center gap-3 rounded-md border border-border bg-surface px-3 py-2 text-left hover:border-navy-100 hover:bg-navy-50 disabled:opacity-50"
                  data-testid="quick-pick"
                >
                  <Plus aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{label(r)}</span>
                    <span className="text-xs text-ink-muted">
                      {r.kind === "part" ? tEstimate.part : tEstimate.labour} · {range(r.min_paise, r.max_paise, locale)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="contents lg:flex lg:flex-col lg:gap-6">
        <section aria-labelledby="lines-title" className="space-y-3">
          <h2 id="lines-title" className="font-semibold">
            {t.itemsTitle}
          </h2>
          {rows.length === 0 ? (
            <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-5 text-center text-sm text-ink-muted">{t.empty}</p>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => {
                const paise = paiseOf(r.rupees);
                const above = r.max !== null && paise !== null && paise > r.max;
                const shownName = r.name.trim() || t.unnamed; // for screen-reader labels
                return (
                  <li key={r.uid} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="estimate-row">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        {r.key ? (
                          <>
                            <p className="font-semibold">{r.name}</p>
                            <p className="text-xs text-ink-muted">
                              {r.kind === "part" ? tEstimate.part : tEstimate.labour}
                              {r.min !== null && r.max !== null ? ` · ${fmt(t.usualRange, { range: range(r.min, r.max, locale) })}` : null}
                            </p>
                          </>
                        ) : (
                          <div className="space-y-2">
                            <input
                              id={`${r.uid}-name`}
                              value={r.name}
                              onChange={(e) => update(r.uid, { name: e.target.value })}
                              maxLength={ESTIMATE_ITEM_NAME_MAX}
                              placeholder={t.customName}
                              aria-label={t.customName}
                              aria-invalid={(checked && nameBad(r)) || undefined}
                              className={cn(
                                "h-11 w-full rounded-md border bg-surface px-3 text-base focus:border-navy-700",
                                checked && nameBad(r) ? "border-red-600" : "border-border",
                              )}
                            />
                            <fieldset className="flex gap-2">
                              <legend className="sr-only">{fmt(t.kindFor, { name: shownName })}</legend>
                              {(["part", "labour"] as const).map((k) => (
                                <label
                                  key={k}
                                  className={cn(
                                    "flex h-9 cursor-pointer items-center rounded-full border px-3 text-sm font-medium has-focus-visible:ring-2 has-focus-visible:ring-navy-700",
                                    r.kind === k ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border text-ink-muted",
                                  )}
                                >
                                  <input type="radio" name={`${r.uid}-kind`} value={k} checked={r.kind === k} onChange={() => update(r.uid, { kind: k })} className="sr-only" />
                                  {k === "part" ? tEstimate.part : tEstimate.labour}
                                </label>
                              ))}
                            </fieldset>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setRows(rows.filter((x) => x.uid !== r.uid))}
                        aria-label={fmt(t.remove, { name: shownName })}
                        className="-m-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 aria-hidden="true" className="size-5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <label htmlFor={`${r.uid}-price`} className="sr-only">
                        {fmt(t.priceFor, { name: shownName })}
                      </label>
                      <span aria-hidden="true" className="text-lg font-semibold text-ink-muted">
                        ₹
                      </span>
                      <input
                        id={`${r.uid}-price`}
                        value={r.rupees}
                        onChange={(e) => update(r.uid, { rupees: e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 6) })}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        aria-invalid={(checked && priceBad(r)) || undefined}
                        aria-describedby={above ? `${r.uid}-above` : undefined}
                        className={cn(
                          "h-12 w-full rounded-md border bg-surface px-3 text-lg font-semibold tabular-nums focus:border-navy-700",
                          checked && priceBad(r) ? "border-red-600" : "border-border",
                        )}
                        data-testid="estimate-price"
                      />
                    </div>
                    {above ? (
                      <p id={`${r.uid}-above`} className="flex items-start gap-2 rounded-md bg-amber-100 p-2.5 text-sm font-medium text-amber-800" data-testid="above-warning">
                        <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                        {t.aboveWarning}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <Button
            variant="outline"
            block
            disabled={full}
            onClick={() => add({ kind: "part", name: "", rupees: "", key: null, min: null, max: null })}
            data-testid="add-custom"
          >
            <Plus aria-hidden="true" />
            {t.customAdd}
          </Button>
          {full ? <p className="text-sm text-ink-muted">{fmt(t.tooMany, { n: ESTIMATE_MAX_ITEMS })}</p> : null}
        </section>

        <div className="space-y-1.5">
          <label htmlFor="estimate-note" className="text-sm font-semibold">
            {t.note}
          </label>
          <textarea
            id="estimate-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={ESTIMATE_NOTE_MAX}
            rows={3}
            placeholder={t.noteHint}
            className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700"
          />
        </div>

        <div className="sticky bottom-20 z-10 -mx-4 space-y-2 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border">
          <dl className="space-y-0.5 text-sm">
            <div className="flex items-baseline justify-between">
              <dt>{t.repairTotal}</dt>
              <dd className="font-semibold tabular-nums" data-testid="builder-total">
                {formatINR(totalPaise, locale)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-muted">{plan ? t.withPlan : fmt(t.withFee, { fee: formatINR(feePaise, locale) })}</dt>
              <dd className="font-bold tabular-nums" data-testid="builder-with-fee">
                {formatINR(totalPaise + feePaise, locale)}
              </dd>
            </div>
          </dl>
          {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
          <Button variant="cta" size="lg" block disabled={!hydrated || pending || noNetwork} onClick={send}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
            {pending ? t.sending : t.send}
          </Button>
        </div>
      </div>
    </div>
  );
}
