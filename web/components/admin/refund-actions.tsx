"use client";

import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import type { DeniedResult } from "@/lib/auth/admin-action";
import type { RefundActionResult, WaiveActionResult } from "@/lib/actions/admin-refunds";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { rupeesInput } from "@/lib/payouts/rules";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { useRunner } from "@/components/admin/kit/use-runner";

/*
 * Staff money actions on the admin booking page (P7-T08; 05 §6.4, 06 §7):
 *   RefundForm  an online payment: amount (starts at what can still be refunded) → confirm with a
 *               reason → Razorpay. The page refreshes with the refund's state.
 *   WaiveFee    a cancelled booking's unpaid late-cancel fee, with a reason.
 */

type Labels = Messages["admin"]["bk"]["pay"];
type Refund = { paymentId: string; amountPaise: number; reason: string };

const field = "h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";

/** 180020 → "1800.20", 59900 → "599". */
function rupeesText(paise: number): string {
  return paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100);
}

function Done({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700">
      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
      {text}
    </p>
  );
}

export function RefundForm({
  paymentId,
  refundablePaise,
  action,
  locale,
  t,
  te,
}: {
  paymentId: string;
  refundablePaise: number;
  action: (input: Refund) => Promise<RefundActionResult | DeniedResult>;
  locale: Locale;
  t: Labels;
  te: Messages["errors"];
}) {
  const [amount, setAmount] = useState(rupeesText(refundablePaise));
  const [bad, setBad] = useState(false);
  // The amount being confirmed (paise); 0 = the dialog is closed.
  const [asking, setAsking] = useState(0);
  const [done, setDone] = useState<{ paise: number; status: "pending" | "processed" } | null>(null);
  const { pending, error, run } = useRunner(te);
  const id = `refund-amount-${paymentId}`;
  const max = formatINR(refundablePaise, locale);

  return (
    <form
      className="space-y-2"
      data-testid="refund-form"
      onSubmit={(event) => {
        event.preventDefault();
        const paise = rupeesInput(amount);
        if (paise === null || paise < 100 || paise > refundablePaise) return setBad(true); // Razorpay refunds ₹1 or more
        setBad(false);
        setDone(null);
        setAsking(paise);
      }}
    >
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="flex-1 space-y-1 text-xs font-medium text-ink-muted">
          <span>{t.amountLabel}</span>
          <input
            id={id}
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            aria-invalid={bad || undefined}
            className={field}
            data-testid="refund-amount"
          />
        </label>
        <Button type="submit" variant="outline" size="sm" className="h-10" data-testid="refund-open">
          {t.refundButton}
        </Button>
      </div>
      <p className="text-xs text-ink-muted">{fmt(t.refundable, { amount: max })}</p>
      {bad ? <FormMessage tone="error">{fmt(t.amountProblem, { amount: max })}</FormMessage> : null}
      {done ? <Done text={fmt(done.status === "processed" ? t.done : t.started, { amount: formatINR(done.paise, locale) })} /> : null}
      <ConfirmWithReason
        open={asking > 0}
        onClose={() => setAsking(0)}
        onConfirm={(reason) => {
          const paise = asking;
          let status: "pending" | "processed" = "pending";
          run(
            async () => {
              const result = await action({ paymentId, amountPaise: paise, reason });
              if (result.ok) status = result.status;
              return result;
            },
            () => {
              setAsking(0);
              setDone({ paise, status });
            },
          );
        }}
        title={fmt(t.confirmTitle, { amount: formatINR(asking, locale) })}
        body={t.confirmBody}
        reasonLabel={t.reasonLabel}
        reasonNeeded={t.reasonNeeded}
        confirmLabel={t.confirm}
        keepLabel={t.keep}
        pendingLabel={t.pending}
        closeLabel={t.close}
        pending={pending}
        error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
        minLength={5}
      />
    </form>
  );
}

export function WaiveFee({
  bookingId,
  feeText,
  action,
  t,
  te,
}: {
  bookingId: string;
  feeText: string;
  action: (bookingId: string, reason: string) => Promise<WaiveActionResult | DeniedResult>;
  t: Labels;
  te: Messages["errors"];
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const { pending, error, run } = useRunner(te);
  return (
    <div className="space-y-2">
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="waive-open">
        {t.waiveButton}
      </Button>
      {done ? <Done text={t.waived} /> : null}
      <ConfirmWithReason
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={(reason) =>
          run(
            () => action(bookingId, reason),
            () => {
              setOpen(false);
              setDone(true);
            },
          )
        }
        title={fmt(t.waiveTitle, { amount: feeText })}
        body={t.waiveBody}
        reasonLabel={t.reasonLabel}
        reasonNeeded={t.reasonNeeded}
        confirmLabel={t.waiveConfirm}
        keepLabel={t.keep}
        pendingLabel={t.waiving}
        closeLabel={t.close}
        pending={pending}
        error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
        minLength={5}
      />
    </div>
  );
}
