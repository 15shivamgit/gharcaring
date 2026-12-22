"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { respondScrapOfferAction } from "@/lib/actions/bookings";
import { SCRAP_DECLINE_REASON_MAX } from "@/lib/scrap/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];

/**
 * The customer's answer to a scrap offer (P8-T18, 06 §16): Accept (the partner pays now) or
 * Decline (a sheet with an optional reason; nothing is paid or charged). Customer's own account only.
 */
export function ScrapOfferResponse({ offerId, t, te }: { offerId: string; t: Messages["scrap"]; te: Messages["errors"] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  const [choice, setChoice] = useState<"accept" | "decline" | null>(null);
  const sending = useRef(false);

  function answer(accept: boolean) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    setChoice(accept ? "accept" : "decline");
    startTransition(async () => {
      try {
        const result = await respondScrapOfferAction(offerId, accept, accept ? null : reason);
        if (result.ok) {
          setOpen(false);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh(); // revised or answered meanwhile
        setProblem(result.code in te ? (result.code as ErrorKey) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-muted">{t.intro}</p>
      {problem && !open ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="success" size="lg" block disabled={!hydrated || pending || offline} onClick={() => answer(true)}>
          {pending && choice === "accept" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCircle2 aria-hidden="true" />}
          {t.accept}
        </Button>
        <Button
          variant="outline"
          size="lg"
          block
          disabled={!hydrated || pending || offline}
          onClick={() => {
            setProblem(null);
            setOpen(true);
          }}
        >
          <XCircle aria-hidden="true" />
          {t.decline}
        </Button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title={t.declineTitle} closeLabel={t.close}>
        <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700">{t.declineBody}</p>
        <div className="space-y-1.5">
          <label htmlFor="scrap-decline-reason" className="text-sm font-semibold">
            {t.reason}
          </label>
          <textarea
            id="scrap-decline-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={SCRAP_DECLINE_REASON_MAX}
            rows={3}
            className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700"
          />
        </div>
        {problem && open ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <Button variant="danger" block disabled={!hydrated || pending || offline} onClick={() => answer(false)}>
          {pending && choice === "decline" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {t.declineConfirm}
        </Button>
      </Sheet>
    </div>
  );
}
