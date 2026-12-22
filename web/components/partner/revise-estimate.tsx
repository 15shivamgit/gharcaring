"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Loader2, PencilLine } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { reviseEstimateAction } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type ErrorKey = keyof Messages["errors"];

/**
 * "Revise estimate" while the customer hasn't answered (P3-T09, 06 §2): a confirm sheet, then the
 * sent estimate is taken back (superseded) and the builder opens with its lines filled in.
 */
export function ReviseEstimate({
  bookingId,
  locale,
  t,
  te,
  next = "estimate",
}: {
  bookingId: string;
  locale: Locale;
  t: Messages["partner"]["job"];
  te: Messages["errors"];
  /** The screen that opens afterwards: the estimate builder, or the weigh screen of a scrap pickup (P8-T18). */
  next?: "estimate" | "weigh";
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<ErrorKey | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function revise() {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await reviseEstimateAction(bookingId);
        if (result.ok) {
          router.push(`/${locale}/partner/jobs/${bookingId}/${next}`);
          return;
        }
        if (result.code === "INVALID_TRANSITION") router.refresh(); // the customer answered first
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
      <Button variant="outline" block disabled={!hydrated || noNetwork} onClick={() => setOpen(true)} data-testid="revise-estimate">
        <PencilLine aria-hidden="true" />
        {t.revise}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t.reviseTitle} closeLabel={t.close}>
        <p className="text-sm">{t.reviseBody}</p>
        {problem ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button variant="cta" block disabled={pending || noNetwork} onClick={revise}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.reviseConfirm}
          </Button>
          <Button variant="outline" block onClick={() => setOpen(false)}>
            {t.reviseCancel}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
