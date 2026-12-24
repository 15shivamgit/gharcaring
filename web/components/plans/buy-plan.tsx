"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CreditCard, Loader2 } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { confirmPlanPurchaseAction, startPlanPurchaseAction } from "@/lib/actions/plans";
import { checkoutColor, loadCheckout, type CheckoutSuccess } from "@/lib/payments/checkout-client";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type ErrorKey = keyof Messages["errors"];
type Phase = "idle" | "opening" | "checkout" | "confirming";
type Problem = { error: ErrorKey } | { text: string };

export type BuyPlanAddress = { id: string; label: string; line: string };

/**
 * Buy a plan (P9-T08, 06 §18.2): pick the home it is for, then pay in Razorpay Checkout. The
 * server makes the order from the plan's price in the database; this sends ids only. Paid → the
 * plan's receipt.
 */
export function BuyPlan({
  planId,
  planName,
  amount,
  addresses,
  locale,
  t,
  te,
}: {
  planId: string;
  planName: string;
  /** The price, formatted ("₹349"); the server uses its own number. */
  amount: string;
  addresses: BuyPlanAddress[];
  locale: Locale;
  t: Messages["plans"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline();
  const [addressId, setAddressId] = useState(addresses[0]?.id ?? "");
  const [phase, setPhase] = useState<Phase>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);

  // Codes whose general wording is about bookings get a plan's own text.
  const own: Record<string, string> = {
    PAYMENTS_OFF: t.paymentsOff,
    PAYMENT_MISMATCH: t.priceChanged,
    PAYMENT_INVALID: t.payNotConfirmed,
    CUSTOMER_BLOCKED: t.blocked,
  };

  function fail(code: string) {
    const text = own[code];
    setProblem(text ? { text } : { error: code in te ? (code as ErrorKey) : "generic" });
    setPhase("idle");
    // The plan changed meanwhile: show its terms as they are now.
    if (code === "PAYMENT_MISMATCH") router.refresh();
  }

  async function confirm(customerPlanId: string, response: CheckoutSuccess) {
    setPhase("confirming");
    try {
      const result = await confirmPlanPurchaseAction(customerPlanId, response);
      if (!result.ok) return fail(result.code);
      router.replace(`/${locale}/app/plans/${result.data.id}?bought=1`);
    } catch {
      fail(navigator.onLine ? "generic" : "network");
    }
  }

  // A click is a discrete event: the button is disabled before a second tap can land.
  async function pay() {
    setProblem(null);
    setPhase("opening");
    try {
      const start = await startPlanPurchaseAction(planId, addressId);
      if (!start.ok) return fail(start.code);
      const Checkout = await loadCheckout();
      const d = start.data;
      const checkout = new Checkout({
        key: d.keyId,
        amount: d.amountPaise,
        currency: d.currency,
        order_id: d.orderId,
        name: "GharCare",
        description: `${planName} · ${d.receiptNo}`,
        prefill: { name: d.name || undefined, contact: d.phone || undefined },
        theme: { color: checkoutColor() },
        handler: (response) => void confirm(d.customerPlanId, response),
        modal: { ondismiss: () => setPhase("idle") },
      });
      checkout.on("payment.failed", () => setProblem({ text: t.payFailed }));
      setPhase("checkout");
      checkout.open();
    } catch {
      fail(navigator.onLine ? "generic" : "network");
    }
  }

  const working = phase === "opening" || phase === "confirming";
  return (
    <div className="space-y-4" data-testid="buy-plan">
      <fieldset className="space-y-2">
        <legend className="text-base font-semibold">{t.whichHome}</legend>
        <p className="text-sm text-ink-muted">{t.whichHomeHint}</p>
        {addresses.map((a) => (
          <label
            key={a.id}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border bg-surface p-3 text-sm",
              a.id === addressId ? "border-navy-700" : "border-border",
            )}
          >
            <input
              type="radio"
              name="addressId"
              value={a.id}
              checked={a.id === addressId}
              onChange={() => setAddressId(a.id)}
              disabled={phase !== "idle"}
              className="mt-0.5 size-5 accent-navy-700"
            />
            <span>
              <span className="block font-semibold">{a.label}</span>
              <span className="block text-ink-muted">{a.line}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-2">
        <Button variant="cta" size="lg" block disabled={!hydrated || noNetwork || phase !== "idle" || !addressId} onClick={() => void pay()} data-testid="buy-plan-pay">
          {working ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CreditCard aria-hidden="true" />}
          {phase === "opening" ? t.opening : phase === "confirming" ? t.confirming : fmt(t.pay, { amount })}
        </Button>
        <p className="text-xs text-ink-muted">{t.payHint}</p>
        {problem ? <FormMessage tone="error">{"text" in problem ? problem.text : te[problem.error]}</FormMessage> : null}
      </div>
    </div>
  );
}
