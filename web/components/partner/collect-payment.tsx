"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Banknote, CheckCircle2, CreditCard, Loader2, Smartphone, Wallet } from "lucide-react";
import type { PaymentPayee } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { collectPaymentAction } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];
type Choice = "cash" | "upi_company" | "upi_own" | "online";

const PAY: Record<Choice, { method: "cash" | "upi_direct" | "razorpay"; paidTo: PaymentPayee }> = {
  cash: { method: "cash", paidTo: "mechanic" },
  upi_company: { method: "upi_direct", paidTo: "company" },
  upi_own: { method: "upi_direct", paidTo: "mechanic" },
  online: { method: "razorpay", paidTo: "company" },
};

/**
 * "Complete job" / "Record payment" and the collect sheet (P3-T10, FR-M-13, 06 §2): the amount to
 * collect, how the customer paid — cash, UPI to GharCare's UPI ID (only when the company has one)
 * or UPI to the partner (not for in-house technicians, P3-T15) — and "Received ₹X". The server
 * checks the amount equals what is due. While online payments are on, completing also offers
 * "Customer pays online" (P7-T02): the job completes unpaid and the customer pays in the app.
 */
export function CollectPayment({
  bookingId,
  mode,
  amountPaise,
  amount,
  companyUpi,
  ownUpi,
  inHouse = false,
  online = false,
  t,
  te,
}: {
  bookingId: string;
  /** `complete` = in_repair → completed; `record` = the fee after a rejected estimate; `finish` = a plan visit with nothing to repair (P9-T09). */
  mode: "complete" | "record" | "finish";
  amountPaise: number;
  /** `amountPaise` formatted, e.g. "₹4,099". */
  amount: string;
  /** GharCare's UPI ID (`company_upi_id`), or null when not set. */
  companyUpi: string | null;
  /** The partner's own UPI ID from their profile, if any. */
  ownUpi: string | null;
  /** A salaried in-house technician (P3-T15): no "UPI to my account" — cash or UPI to GharCare only. */
  inHouse?: boolean;
  /** Offer "Customer pays online" (P7-T02): only when completing and while Razorpay keys are set. */
  online?: boolean;
  t: Messages["partner"]["collect"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const options: { value: Choice; label: string; detail: string | null; icon: typeof Banknote }[] = [
    { value: "cash", label: t.cash, detail: null, icon: Banknote },
    ...(companyUpi ? [{ value: "upi_company" as const, label: t.upiCompany, detail: fmt(t.upiTo, { upi: companyUpi }), icon: Smartphone }] : []),
    ...(inHouse ? [] : [{ value: "upi_own" as const, label: t.upiOwn, detail: ownUpi ? fmt(t.upiTo, { upi: ownUpi }) : t.upiOwnNoId, icon: Wallet }]),
    ...(online && mode === "complete" ? [{ value: "online" as const, label: t.online, detail: t.onlineDetail, icon: CreditCard }] : []),
  ];
  const check = {
    cash: t.checkCash,
    upi_company: fmt(t.checkCompany, { amount, upi: companyUpi ?? "" }),
    upi_own: fmt(t.checkOwn, { amount }),
    online: fmt(t.checkOnline, { amount }),
  };

  function confirm() {
    if (!choice || sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const { method, paidTo } = PAY[choice];
        const result = await collectPaymentAction(bookingId, mode, method, amountPaise, paidTo);
        if (result.ok) {
          setOpen(false);
          return;
        }
        // The amount due or the status changed meanwhile (e.g. staff) → show the fresh numbers.
        if (result.code === "PAYMENT_MISMATCH" || result.code === "INVALID_TRANSITION" || result.code === "VALIDATION") router.refresh();
        setProblem(result.code in te ? (result.code as ErrorKey) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <>
      <Button
        variant={mode === "finish" ? "outline" : "cta"}
        size="lg"
        block
        disabled={!hydrated || noNetwork}
        onClick={() => setOpen(true)}
        data-testid={mode === "finish" ? "job-finish-visit" : "job-action"}
      >
        <CheckCircle2 aria-hidden="true" />
        {mode === "complete" ? t.completeJob : mode === "finish" ? t.finishVisit : t.recordPayment}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.title} closeLabel={t.close}>
        <div className="rounded-md bg-navy-50 p-4 text-center">
          <p className="text-sm text-ink-muted">{t.amountLabel}</p>
          <p className="text-3xl font-bold tabular-nums" data-testid="collect-amount">
            {amount}
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">{t.howPaid}</legend>
          {options.map(({ value, label, detail, icon: Icon }) => (
            <label
              key={value}
              className={cn(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-md border bg-surface px-3 py-2 has-focus-visible:ring-2 has-focus-visible:ring-navy-700",
                choice === value ? "border-2 border-navy-700" : "border-border",
              )}
            >
              <input
                type="radio"
                name="collect-method"
                value={value}
                checked={choice === value}
                onChange={() => setChoice(value)}
                className="size-5 shrink-0 accent-navy-700"
              />
              <Icon aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
              <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                {detail ? <span className="block text-xs break-all text-ink-muted">{detail}</span> : null}
              </span>
            </label>
          ))}
        </fieldset>

        {choice ? (
          <p className="rounded-md bg-amber-100 p-3 text-sm font-medium text-amber-800" data-testid="collect-check">
            {check[choice]}
          </p>
        ) : null}
        {problem ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <Button variant="success" size="lg" block disabled={!hydrated || !choice || pending || noNetwork} onClick={confirm} data-testid="collect-confirm">
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCircle2 aria-hidden="true" />}
          {pending ? t.saving : choice === "online" ? t.confirmOnline : fmt(t.confirm, { amount })}
        </Button>
      </Sheet>
    </>
  );
}
