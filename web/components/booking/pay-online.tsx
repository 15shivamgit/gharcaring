"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CheckCircle2, CreditCard, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { confirmOnlinePaymentAction, startOnlinePaymentAction } from "@/lib/actions/payments";
import { checkoutColor, loadCheckout, type CheckoutSuccess } from "@/lib/payments/checkout-client";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];
type Phase = "idle" | "opening" | "checkout" | "confirming" | "done";
type Problem = { error: ErrorKey } | { failed: true };

/** Codes after which the page's numbers are stale (paid another way, total changed). */
const STALE = new Set(["ALREADY_PAID", "INVALID_TRANSITION", "PAYMENT_MISMATCH"]);

/**
 * "Pay ₹X online" on a completed, unpaid booking (P7-T02, 05 §6.2, 08 §2). The server makes the
 * Razorpay order from the amount in the database; this sends only the booking id. Checkout's
 * script loads on the tap. Its signed answer goes back to the server, which marks the booking paid;
 * the page then refreshes to the receipt.
 */
export function PayOnline({
  bookingId,
  amount,
  hint,
  t,
  te,
}: {
  bookingId: string;
  /** The amount due, formatted ("₹4,099"); the server uses its own number. */
  amount: string;
  /** Under the button; default: online or pay the technician (a late-cancel fee has no technician to pay, P7-T08). */
  hint?: string;
  t: Messages["bookings"]["payment"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline();
  const [phase, setPhase] = useState<Phase>("idle");
  const [problem, setProblem] = useState<Problem | null>(null);

  function fail(code: string) {
    if (STALE.has(code)) router.refresh();
    setProblem({ error: code in te ? (code as ErrorKey) : "generic" });
    setPhase("idle");
  }

  async function confirm(response: CheckoutSuccess) {
    setPhase("confirming");
    try {
      const result = await confirmOnlinePaymentAction(bookingId, response);
      if (!result.ok) return fail(result.code);
      setPhase("done");
    } catch {
      fail(navigator.onLine ? "generic" : "network");
    }
  }

  // A click is a discrete event: the button is disabled before a second tap can land.
  async function pay() {
    setProblem(null);
    setPhase("opening");
    try {
      const start = await startOnlinePaymentAction(bookingId);
      if (!start.ok) return fail(start.code);
      const Checkout = await loadCheckout();
      const d = start.data;
      const checkout = new Checkout({
        key: d.keyId,
        amount: d.amountPaise,
        currency: d.currency,
        order_id: d.orderId,
        name: "GharCare",
        description: d.bookingCode,
        prefill: { name: d.name || undefined, contact: d.phone || undefined },
        theme: { color: checkoutColor() },
        handler: (response) => void confirm(response),
        modal: {
          // Closed without paying: nothing changed, the button is ready again.
          ondismiss: () => setPhase("idle"),
        },
      });
      // Checkout lets them try again inside the popup; the message stays for when it closes.
      checkout.on("payment.failed", () => setProblem({ failed: true }));
      setPhase("checkout");
      checkout.open();
    } catch {
      fail(navigator.onLine ? "generic" : "network");
    }
  }

  const working = phase === "opening" || phase === "confirming";
  return (
    <section className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="pay-online">
      <Button variant="cta" size="lg" block disabled={!hydrated || noNetwork || phase !== "idle"} onClick={() => void pay()} data-testid="pay-online-button">
        {working ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CreditCard aria-hidden="true" />}
        {phase === "opening" ? t.opening : phase === "confirming" ? t.confirming : fmt(t.payOnline, { amount })}
      </Button>
      <p className="text-xs text-ink-muted">{hint ?? t.payOnlineHint}</p>
      {phase === "done" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700" data-testid="pay-online-done">
          <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
          {t.paySuccess}
        </p>
      ) : null}
      {problem ? <FormMessage tone="error">{"failed" in problem ? t.payFailed : te[problem.error]}</FormMessage> : null}
    </section>
  );
}
