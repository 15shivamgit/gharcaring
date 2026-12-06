"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { respondEstimateAction } from "@/lib/actions/bookings";
import { REJECT_REASON_MAX } from "@/lib/bookings/job-rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];

/**
 * The customer's answer to an estimate (P3-T09, FR-C-15): Approve (the repair starts) or Reject
 * (a sheet with an optional reason; only the inspection fee is due). Always from the customer's
 * own account — the service refuses anyone else.
 */
export function EstimateResponse({
  estimateId,
  fee,
  t,
  te,
}: {
  estimateId: string;
  /** Formatted inspection fee, e.g. "₹199". */
  fee: string;
  t: Messages["bookings"]["estimate"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline(); // P6-T08: answering needs the network
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  const [choice, setChoice] = useState<"approve" | "reject" | null>(null);
  const sending = useRef(false);

  function answer(approve: boolean) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    setChoice(approve ? "approve" : "reject");
    startTransition(async () => {
      try {
        const result = await respondEstimateAction(estimateId, approve, approve ? null : reason);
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
          {pending && choice === "approve" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <CheckCircle2 aria-hidden="true" />}
          {t.approve}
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
          {t.reject}
        </Button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title={t.rejectTitle} closeLabel={t.close}>
        <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700">{fmt(t.rejectBody, { fee })}</p>
        <div className="space-y-1.5">
          <label htmlFor="estimate-reject-reason" className="text-sm font-semibold">
            {t.reason}
          </label>
          <textarea
            id="estimate-reject-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={REJECT_REASON_MAX}
            rows={3}
            placeholder={t.reasonHint}
            className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700 focus:outline-none"
          />
        </div>
        {problem && open ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <Button variant="danger" block disabled={!hydrated || pending || offline} onClick={() => answer(false)}>
          {pending && choice === "reject" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {t.rejectConfirm}
        </Button>
      </Sheet>
    </div>
  );
}
