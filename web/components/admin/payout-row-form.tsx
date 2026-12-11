"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { DeniedResult } from "@/lib/auth/admin-action";
import type { PayoutActionResult } from "@/lib/actions/admin-payouts";
import { fmt } from "@/lib/i18n/format";
import { PAYOUT_REFERENCE, rupeesInput } from "@/lib/payouts/rules";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { useRunner } from "@/components/admin/kit/use-runner";

/*
 * "Mark paid / received" for one partner (P7-T06, 09 §6.5). The amount starts at the full due
 * (smaller = partial); the reference (UTR) is required; Enter submits. The server recomputes what
 * is due, writes the payout and refreshes the page, so a settled row leaves the list. Remount with
 * a new key when the due changes.
 */

type Labels = Messages["admin"]["po"];
type Payout = { mechanicId: string; until: string; amountPaise: number; reference: string };

const field = "h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";

/** 180020 → "1800.20", 59900 → "599". */
function rupeesText(paise: number): string {
  return paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100);
}

export function PayoutRowForm({
  mechanicId,
  until,
  duePaise,
  dueText,
  action,
  t,
  te,
}: {
  mechanicId: string;
  until: string;
  duePaise: number;
  /** The full due, formatted for the "up to" hint. */
  dueText: string;
  action: (input: Payout) => Promise<PayoutActionResult | DeniedResult>;
  t: Labels;
  te: Messages["errors"];
}) {
  const max = Math.abs(duePaise);
  const [amount, setAmount] = useState(rupeesText(max));
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<"amount" | "reference" | null>(null);
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useRunner(te);
  const pay = duePaise > 0;

  function submit() {
    const amountPaise = rupeesInput(amount);
    const ref = reference.trim();
    if (amountPaise === null || amountPaise > max) return setProblem("amount");
    if (!PAYOUT_REFERENCE.test(ref)) return setProblem("reference");
    setProblem(null);
    setSaved(false);
    run(
      () => action({ mechanicId, until, amountPaise, reference: ref }),
      () => setSaved(true),
    );
  }

  const amountId = `payout-amount-${mechanicId}`;
  const referenceId = `payout-reference-${mechanicId}`;
  return (
    <form
      className="space-y-2"
      data-testid="payout-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
        <label htmlFor={amountId} className="space-y-1 text-xs font-medium text-ink-muted">
          <span>{t.amount}</span>
          <input
            id={amountId}
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={problem === "amount" || undefined}
            className={field}
            data-testid="payout-amount"
          />
        </label>
        <label htmlFor={referenceId} className="space-y-1 text-xs font-medium text-ink-muted">
          <span>{t.reference}</span>
          <input
            id={referenceId}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder={t.referenceHint}
            autoComplete="off"
            maxLength={40}
            aria-invalid={problem === "reference" || undefined}
            className={field}
            data-testid="payout-reference"
          />
        </label>
        <Button type="submit" size="sm" disabled={pending} className="h-10" data-testid="payout-submit">
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.saving : pay ? t.markPaid : t.markReceived}
        </Button>
      </div>
      {problem === "amount" ? <FormMessage tone="error">{fmt(t.badAmount, { max: dueText })}</FormMessage> : null}
      {problem === "reference" ? <FormMessage tone="error">{t.badReference}</FormMessage> : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved ? (
        <p role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {t.saved}
        </p>
      ) : null}
    </form>
  );
}
