"use client";

import { useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2, StickyNote, UserMinus, UserPlus, XCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { AssignableMechanic } from "@/lib/data/bookings";
import {
  adminAssignAction,
  adminCancelAction,
  adminNoteAction,
  adminUnassignAction,
  type AdminActionResult,
} from "@/lib/actions/admin-bookings";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { cn } from "@/lib/utils/cn";

type SheetName = "assign" | "unassign" | "cancel" | null;
type Done = "doneAssigned" | "doneUnassigned" | "doneCancelled" | "doneNote";
type Problem = keyof Messages["errors"] | "pickMechanic" | "reasonNeeded";

/** Refusals of `adminAssign` that a reason gets past: something changed since the list was loaded. */
const NEEDS_REASON: readonly string[] = ["MECHANIC_NO_SKILL", "MECHANIC_BUSY", "MECHANIC_OFF_SCHEDULE", "PAIR_BLOCKED"] satisfies (keyof Messages["errors"])[];

const textareaClass =
  "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";

/**
 * Staff actions on a booking (P2-T10). Which buttons show is decided on the server from the
 * booking's status; the services check everything again. Success refreshes the page (the action
 * calls refresh()), and the "done" message here survives that refresh.
 */
export function AdminBookingActions({
  bookingId,
  currentMechanicId,
  mechanics,
  can,
  cancelNote = null,
  t,
  te,
}: {
  bookingId: string;
  currentMechanicId: string | null;
  mechanics: AssignableMechanic[];
  can: { assign: boolean; unassign: boolean; cancel: boolean };
  /** P9-T09: a plan visit — whether cancelling gives the visit back (06 §18.3). */
  cancelNote?: string | null;
  t: Messages["admin"]["bk"];
  te: Messages["errors"];
}) {
  const [open, setOpen] = useState<SheetName>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const [mechanicId, setMechanicId] = useState<string | null>(null);
  /** The technician the server asked a reason for. */
  const [refusedId, setRefusedId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");

  const picked = mechanics.find((m) => m.id === mechanicId);
  const needsOverride = Boolean(picked && (!picked.hasSkill || picked.busy || picked.offSchedule || picked.chatBlocked || picked.id === refusedId));

  function show(which: Exclude<SheetName, null>) {
    setProblem(null);
    setDone(null);
    setReason("");
    setMechanicId(null);
    setRefusedId(null);
    setOpen(which);
  }

  function submit(work: () => Promise<AdminActionResult>, success: Done, after?: () => void) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setOpen(null);
          setDone(success);
          after?.();
          return;
        }
        if (NEEDS_REASON.includes(result.code)) setRefusedId(mechanicId);
        setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const problemText = problem === "pickMechanic" ? t.pickMechanic : problem === "reasonNeeded" ? t.reasonNeeded : problem ? te[problem] : null;
  const errorIn = (sheet: SheetName) => (problem && open === sheet ? <FormMessage tone="error">{problemText}</FormMessage> : null);

  return (
    <section aria-labelledby="actions-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
      <h2 id="actions-title" className="font-semibold">
        {t.actionsTitle}
      </h2>

      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t[done]}
        </p>
      ) : null}

      {/* Hidden when no action applies (a cancelled booking), so no empty gap sits above the note. */}
      <div className="flex flex-col gap-2 empty:hidden">
        {can.assign ? (
          <Button onClick={() => show("assign")} block>
            <UserPlus aria-hidden="true" />
            {currentMechanicId ? t.reassign : t.assign}
          </Button>
        ) : null}
        {can.unassign ? (
          <Button variant="outline" onClick={() => show("unassign")} block>
            <UserMinus aria-hidden="true" />
            {t.unassign}
          </Button>
        ) : null}
        {can.cancel ? (
          <Button variant="ghost" onClick={() => show("cancel")} block className="text-red-600 hover:bg-red-50">
            <XCircle aria-hidden="true" />
            {t.cancel}
          </Button>
        ) : null}
      </div>

      <form
        className="space-y-2 border-t border-border pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!note.trim()) return;
          setOpen(null);
          submit(() => adminNoteAction(bookingId, note), "doneNote", () => setNote(""));
        }}
      >
        <label htmlFor="admin-note" className="flex items-center gap-2 text-sm font-medium">
          <StickyNote aria-hidden="true" className="size-4 text-navy-700" />
          {t.noteLabel}
        </label>
        <textarea id="admin-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.notePlaceholder} className={textareaClass} />
        {problem && open === null ? <FormMessage tone="error">{problemText}</FormMessage> : null}
        <Button type="submit" variant="outline" size="sm" disabled={pending || !note.trim()}>
          {t.noteSave}
        </Button>
      </form>

      {can.assign ? (
        <Sheet open={open === "assign"} onClose={() => setOpen(null)} title={t.assignTitle} closeLabel={t.close}>
          {mechanics.length === 0 ? (
            <p className="text-sm text-ink-muted">{t.noMechanics}</p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="sr-only">{t.assignTitle}</legend>
              {mechanics.map((m) => (
                <label
                  key={m.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 has-checked:border-navy-700 has-checked:bg-navy-50",
                    m.id === currentMechanicId && "opacity-60",
                  )}
                >
                  <input
                    type="radio"
                    name="mechanic"
                    value={m.id}
                    checked={mechanicId === m.id}
                    disabled={m.id === currentMechanicId}
                    onChange={() => {
                      setMechanicId(m.id);
                      setProblem(null);
                    }}
                    className="mt-1 size-4 accent-navy-700"
                  />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-semibold">{m.fullName ?? m.phone}</span>
                    <span className="text-xs text-ink-muted">
                      {m.baseCity ?? "—"} · ★ {m.ratingAvg.toFixed(1)}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-1 text-xs font-semibold">
                      {m.inHouse ? <span className="rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">{t.inHouse}</span> : null}
                      {m.sameCity ? <span className="rounded-full bg-green-50 px-2 py-0.5 text-green-700">{t.sameCity}</span> : null}
                      {!m.hasSkill ? <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">{t.noSkill}</span> : null}
                      {m.busy ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">{t.busy}</span> : null}
                      {m.offSchedule ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800" data-testid="pick-off-schedule">
                          {t.offSchedule}
                        </span>
                      ) : null}
                      {m.chatBlocked ? (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-600" data-testid="pick-chat-blocked">
                          {t.chatBlocked}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {needsOverride ? (
            <div className="space-y-1">
              <label htmlFor="override-reason" className="text-sm font-semibold">
                {t.overrideLabel}
              </label>
              <p className="text-xs text-ink-muted">{t.overrideHint}</p>
              <textarea id="override-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} />
            </div>
          ) : null}
          {errorIn("assign")}
          <Button
            block
            disabled={pending}
            aria-busy={pending}
            onClick={() => {
              if (!mechanicId) return setProblem("pickMechanic");
              if (needsOverride && !reason.trim()) return setProblem("reasonNeeded");
              submit(() => adminAssignAction(bookingId, mechanicId, needsOverride ? reason : ""), "doneAssigned");
            }}
          >
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending ? t.saving : t.assignConfirm}
          </Button>
        </Sheet>
      ) : null}

      {can.unassign ? (
        <Sheet open={open === "unassign"} onClose={() => setOpen(null)} title={t.unassignTitle} closeLabel={t.close}>
          <p className="text-sm text-ink-muted">{t.unassignBody}</p>
          <label htmlFor="unassign-reason" className="block text-sm font-semibold">
            {t.reasonOptional}
          </label>
          <textarea id="unassign-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} />
          {errorIn("unassign")}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button block disabled={pending} aria-busy={pending} onClick={() => submit(() => adminUnassignAction(bookingId, reason), "doneUnassigned")}>
              {pending ? t.saving : t.unassignConfirm}
            </Button>
            <Button variant="outline" block onClick={() => setOpen(null)} disabled={pending}>
              {t.keep}
            </Button>
          </div>
        </Sheet>
      ) : null}

      {can.cancel ? (
        <ConfirmWithReason
          open={open === "cancel"}
          onClose={() => setOpen(null)}
          onConfirm={(why) => submit(() => adminCancelAction(bookingId, why), "doneCancelled")}
          title={t.cancelTitle}
          body={cancelNote ? `${t.cancelBody} ${cancelNote}` : t.cancelBody}
          reasonLabel={t.reasonRequired}
          reasonNeeded={t.reasonNeeded}
          confirmLabel={t.cancelConfirm}
          keepLabel={t.keep}
          pendingLabel={t.saving}
          closeLabel={t.close}
          pending={pending}
          error={errorIn("cancel")}
        />
      ) : null}
    </section>
  );
}
