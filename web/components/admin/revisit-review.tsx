"use client";

import { useId, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { REVISIT_REASON_MAX, REVISIT_REASON_MIN } from "@/lib/bookings/warranty";
import { adminReviewRevisitAction } from "@/lib/actions/admin-bookings";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/**
 * Approve / Reject a warranty re-visit (P8-T13, FR-D-16, 06 §12) on the staff booking page. A
 * rejection asks why (the customer reads it). The page refreshes on success.
 */
export function RevisitReview({ bookingId, t, te }: { bookingId: string; t: Messages["admin"]["rv"]; te: Messages["errors"] }) {
  const id = useId();
  const hydrated = useHydrated();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<keyof Messages["errors"] | null>(null);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [pending, startTransition] = useTransition();

  function send(approve: boolean) {
    if (!approve && reason.trim().length < REVISIT_REASON_MIN) return setProblem("VALIDATION");
    setProblem(null);
    setBusy(approve ? "approve" : "reject");
    startTransition(async () => {
      const result = await adminReviewRevisitAction(bookingId, approve, approve ? null : reason);
      if (!result.ok) setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "VALIDATION");
      setBusy(null);
    });
  }

  const disabled = !hydrated || pending;
  return (
    <div className="space-y-3" data-testid="revisit-review">
      {rejecting ? (
        <div className="space-y-2">
          <label htmlFor={`${id}-reason`} className="text-sm font-semibold">
            {t.reasonLabel}
          </label>
          <textarea
            id={`${id}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={REVISIT_REASON_MAX}
            rows={3}
            aria-invalid={problem === "VALIDATION" ? true : undefined}
            className="w-full rounded-md border border-border bg-surface p-3 text-sm focus:border-navy-700 aria-invalid:border-red-600"
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="sm" onClick={() => send(false)} disabled={disabled} aria-busy={busy === "reject"}>
              {busy === "reject" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {busy === "reject" ? t.rejecting : t.rejectConfirm}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setRejecting(false)} disabled={disabled}>
              {t.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={() => send(true)} disabled={disabled} aria-busy={busy === "approve"}>
            {busy === "approve" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {busy === "approve" ? t.approving : t.approve}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setRejecting(true)} disabled={disabled}>
            {t.reject}
          </Button>
        </div>
      )}
      {problem ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
    </div>
  );
}
