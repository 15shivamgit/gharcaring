"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { CalendarClock, CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { CANCEL_REASONS, type CancelReasonKey } from "@/lib/bookings/cancel-reasons";
import { cancelBookingAction, rescheduleBookingAction, type BookingActionResult } from "@/lib/actions/bookings";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";
import { DateSlotPicker, firstOpenDate, isSlotOpen, type LabelledDay } from "./date-slot-picker";
import { cn } from "@/lib/utils/cn";

type ErrorKey = keyof Messages["errors"];
type Problem = ErrorKey | "same" | "needSlot";

/**
 * Cancel (confirm sheet with the fee, if any) and Reschedule (date/slot sheet) on the booking
 * detail (P2-T07). The server re-checks every rule; the actions refresh the page on success, and
 * this component keeps the "done" message across that refresh.
 */
export function BookingActions({
  bookingId,
  cancel,
  reschedule,
  slotLabels,
  t,
  tPicker,
  te,
}: {
  bookingId: string;
  /** null = can't cancel now. `fee` = formatted late-cancel fee, or null when free; `planBack` = a plan visit is given back (P9-T09). */
  cancel: { fee: string | null; planBack?: boolean } | null;
  /** null = can't reschedule now. */
  reschedule: { days: LabelledDay[]; date: string; slot: TimeSlot } | null;
  slotLabels: Record<TimeSlot, string>;
  t: Messages["bookings"];
  tPicker: { dateLabel: string; timeLabel: string; noSlotsDay: string; slotFull: string; slotBooked?: string; dayFull?: string; needSlot: string };
  te: Messages["errors"];
}) {
  const router = useRouter();
  // Offline: nothing to send, so nothing to start (P6-T08); the global banner says why.
  const offline = useOffline();
  const [open, setOpen] = useState<"cancel" | "reschedule" | null>(null);
  const [done, setDone] = useState<"cancelled" | "rescheduled" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const [reason, setReason] = useState<CancelReasonKey | null>(null);
  const startDate = reschedule
    ? reschedule.days.some((d) => d.date === reschedule.date)
      ? reschedule.date
      : (firstOpenDate(reschedule.days) ?? reschedule.days[0]?.date ?? "")
    : "";
  const [date, setDate] = useState(startDate);
  const startSlot = reschedule && isSlotOpen(reschedule.days, startDate, reschedule.slot) ? reschedule.slot : undefined;
  const [slot, setSlot] = useState<TimeSlot | undefined>(startSlot);

  function show(which: "cancel" | "reschedule") {
    setProblem(null);
    setDone(null);
    if (which === "reschedule") {
      setDate(startDate);
      setSlot(startSlot);
    }
    setOpen(which);
  }

  function submit(work: () => Promise<BookingActionResult>, success: "cancelled" | "rescheduled") {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setOpen(null);
          setDone(success);
          return;
        }
        if (result.code === "SLOT_UNAVAILABLE" || result.code === "INVALID_TRANSITION") router.refresh();
        setProblem(result.code in te ? (result.code as ErrorKey) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  function confirmCancel() {
    submit(() => cancelBookingAction(bookingId, reason), "cancelled");
  }

  function saveReschedule() {
    if (!reschedule) return;
    if (!slot) return setProblem("needSlot");
    if (date === reschedule.date && slot === reschedule.slot) return setProblem("same");
    submit(() => rescheduleBookingAction(bookingId, date, slot), "rescheduled");
  }

  const problemText =
    problem === "same" ? t.rescheduleSame : problem === "needSlot" ? tPicker.needSlot : problem ? te[problem] : null;

  return (
    <div className="space-y-3">
      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          {done === "cancelled" ? t.cancelDone : t.rescheduleDone}
        </p>
      ) : null}

      {reschedule || cancel ? (
        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          {reschedule ? (
            <Button variant="outline" block onClick={() => show("reschedule")} disabled={offline}>
              <CalendarClock aria-hidden="true" />
              {t.reschedule}
            </Button>
          ) : null}
          {cancel ? (
            <Button variant="ghost" block onClick={() => show("cancel")} disabled={offline} className="text-red-600 hover:bg-red-50">
              <XCircle aria-hidden="true" />
              {t.cancel}
            </Button>
          ) : null}
        </div>
      ) : null}

      {cancel ? (
        <Sheet open={open === "cancel"} onClose={() => setOpen(null)} title={t.cancelTitle} closeLabel={t.close}>
          <p className={cn("rounded-md p-3 text-sm font-medium", cancel.fee ? "bg-orange-50 text-orange-700" : "bg-green-50 text-green-700")}>
            {cancel.fee ? fmt(t.cancelFee, { fee: cancel.fee }) : t.cancelFree}
          </p>
          {cancel.planBack ? (
            <p className="rounded-md bg-green-50 p-3 text-sm font-medium text-green-700" data-testid="cancel-plan-back">
              {t.cancelPlanBack}
            </p>
          ) : null}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">{t.cancelReason}</legend>
            {(Object.keys(CANCEL_REASONS) as CancelReasonKey[]).map((key) => (
              <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border border-border px-3 has-checked:border-navy-700 has-checked:bg-navy-50">
                <input type="radio" name="cancelReason" value={key} checked={reason === key} onChange={() => setReason(key)} className="size-4 accent-navy-700" />
                <span className="text-sm">{t.cancelReasons[key]}</span>
              </label>
            ))}
          </fieldset>
          {problem && open === "cancel" ? <FormMessage tone="error">{problemText}</FormMessage> : null}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button variant="danger" block onClick={confirmCancel} disabled={pending || offline} aria-busy={pending}>
              {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {pending ? t.cancelling : cancel.fee ? fmt(t.cancelConfirmFee, { fee: cancel.fee }) : t.cancelConfirm}
            </Button>
            <Button variant="outline" block onClick={() => setOpen(null)} disabled={pending}>
              {t.cancelKeep}
            </Button>
          </div>
        </Sheet>
      ) : null}

      {reschedule ? (
        <Sheet open={open === "reschedule"} onClose={() => setOpen(null)} title={t.rescheduleTitle} closeLabel={t.close}>
          <div className="space-y-5">
            <DateSlotPicker
              days={reschedule.days}
              date={date}
              slot={slot}
              onDate={(next) => {
                setDate(next);
                setProblem(null);
                if (!isSlotOpen(reschedule.days, next, slot)) setSlot(undefined);
              }}
              onSlot={(next) => {
                setSlot(next);
                setProblem(null);
              }}
              slotLabels={slotLabels}
              t={tPicker}
              name="rescheduleSlot"
            />
          </div>
          {problem && open === "reschedule" ? <FormMessage tone="error">{problemText}</FormMessage> : null}
          <Button variant="primary" block onClick={saveReschedule} disabled={pending || offline} aria-busy={pending}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending ? t.rescheduleSaving : t.rescheduleSave}
          </Button>
        </Sheet>
      ) : null}
    </div>
  );
}
