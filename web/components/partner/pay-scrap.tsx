"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Banknote, CheckCircle2, Loader2, Smartphone, Wallet } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { payScrapOfferAction } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];

/**
 * Weigh & pay, step 2 (P8-T18, 06 §16): the customer accepted, the partner pays them the offer's
 * total by cash or UPI and confirms "Paid ₹X". The server checks the amount equals the offer.
 */
export function PayScrap({ bookingId, amountPaise, amount, t, te }: { bookingId: string; amountPaise: number; amount: string; t: Messages["scrap"]; te: Messages["errors"] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"cash" | "upi_direct">("cash");
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function confirm() {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await payScrapOfferAction(bookingId, method, amountPaise);
        if (result.ok) {
          setOpen(false);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh();
        setProblem(result.code in te ? (result.code as ErrorKey) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const choices = [
    { value: "cash" as const, label: t.payCash, Icon: Banknote },
    { value: "upi_direct" as const, label: t.payUpi, Icon: Smartphone },
  ];

  return (
    <>
      <Button variant="cta" size="lg" block disabled={!hydrated || offline} onClick={() => setOpen(true)} data-testid="job-action">
        <Wallet aria-hidden="true" />
        {fmt(t.payButton, { amount })}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.payTitle} closeLabel={t.close}>
        <p className="text-center text-3xl font-bold text-green-700 tabular-nums">{amount}</p>
        <p className="text-sm">{fmt(t.payBody, { amount })}</p>
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="sr-only">{t.paidBy}</legend>
          {choices.map(({ value, label, Icon }) => (
            <label
              key={value}
              className={cn(
                "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-md border-2 px-3 font-semibold",
                method === value ? "border-navy-700 bg-navy-50" : "border-border bg-surface",
              )}
            >
              <input type="radio" name="scrap-pay" value={value} checked={method === value} onChange={() => setMethod(value)} className="sr-only" />
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </label>
          ))}
        </fieldset>
        {problem ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <Button variant="success" size="lg" block disabled={!hydrated || pending || offline} onClick={confirm} data-testid="scrap-paid">
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCircle2 aria-hidden="true" />}
          {fmt(t.paidConfirm, { amount })}
        </Button>
      </Sheet>
    </>
  );
}
