"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { setReviewHiddenAction } from "@/lib/actions/admin-reviews";
import { HIDE_REASON_MAX } from "@/lib/reviews/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type Problem = keyof Messages["errors"];

/**
 * Staff Hide / Show on one review (P6-T07, 06 §14). Hide asks for an optional reason in a sheet;
 * Show is one tap. The service recomputes the technician's rating and writes the audit row; the
 * page then refreshes with the new rating.
 */
export function ReviewModeration({ bookingId, hidden, t, te }: { bookingId: string; hidden: boolean; t: Messages["admin"]["pt"]; te: Messages["errors"] }) {
  const hydrated = useHydrated();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<"reviewDoneHidden" | "reviewDoneShown" | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function send(hide: boolean) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await setReviewHiddenAction(bookingId, hide, hide ? reason : null);
        if (result.ok) {
          setOpen(false);
          setDone(hide ? "reviewDoneHidden" : "reviewDoneShown");
          return;
        }
        setProblem(result.code in te ? (result.code as Problem) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <div className="space-y-2">
      {done ? (
        <p role="status" className="text-xs font-medium text-green-700">
          {t[done]}
        </p>
      ) : null}
      {problem && !open ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
      {hidden ? (
        <Button variant="outline" size="sm" disabled={!hydrated || pending} onClick={() => send(false)}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Eye aria-hidden="true" />}
          {t.reviewShow}
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={!hydrated || pending}
          onClick={() => {
            setProblem(null);
            setDone(null);
            setReason("");
            setOpen(true);
          }}
        >
          <EyeOff aria-hidden="true" />
          {t.reviewHide}
        </Button>
      )}

      <Sheet open={open} onClose={() => setOpen(false)} title={t.reviewHideTitle} closeLabel={t.close}>
        <p className="text-sm text-ink-muted">{t.reviewHideBody}</p>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-reason`} className="text-sm font-semibold">
            {t.reviewHideReason}
          </label>
          <textarea
            id={`${id}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={HIDE_REASON_MAX}
            rows={3}
            className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700 focus:outline-none"
          />
        </div>
        {problem && open ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <Button variant="danger" block disabled={!hydrated || pending} onClick={() => send(true)}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {t.reviewHideConfirm}
        </Button>
      </Sheet>
    </div>
  );
}
