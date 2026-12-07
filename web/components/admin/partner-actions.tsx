"use client";

import { useId, useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2, PauseCircle, PlayCircle, XCircle } from "lucide-react";
import type { DocumentType, MechanicStatus } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { AdminActionResult } from "@/lib/actions/admin-bookings";
import { approvePartnerAction, reinstatePartnerAction, rejectPartnerAction, suspendPartnerAction } from "@/lib/actions/admin-partners";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type SheetName = "approve" | "reject" | "suspend" | "reinstate";
type Done = "doneApproved" | "doneRejected" | "doneSuspended" | "doneReinstated";
type Problem = keyof Messages["errors"] | "reasonNeeded" | "noteTooShort";

const textareaClass =
  "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

/**
 * Staff actions on a partner (P3-T05, FR-D-04), by status: an application is approved or
 * rejected (reason + documents to take again); an approved partner can be suspended (reason)
 * and a suspended one reinstated. The services check the transition again and write the audit
 * row; success refreshes the page and the "done" line survives the refresh.
 */
export function PartnerActions({
  mechanicId,
  name,
  status,
  documents,
  may,
  t,
  te,
}: {
  mechanicId: string;
  name: string;
  status: MechanicStatus;
  /** What this staff member's role allows here (AC-T01); the actions check again. */
  may: { approve: boolean; reject: boolean; suspend: boolean };
  /** Uploaded documents, for "take again" on reject. */
  documents: { type: DocumentType; label: string }[];
  t: Messages["admin"]["pt"];
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const id = useId();
  const [open, setOpen] = useState<SheetName | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const [reason, setReason] = useState("");
  const [redo, setRedo] = useState<DocumentType[]>([]);

  function show(which: SheetName) {
    setProblem(null);
    setDone(null);
    setReason("");
    setRedo([]);
    setOpen(which);
  }

  function submit(work: () => Promise<AdminActionResult>, success: Done) {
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
        setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  /** Required reason: 5–500 characters after trimming (the service checks the same). */
  function withReason(work: (text: string) => Promise<AdminActionResult>, success: Done) {
    const text = reason.trim();
    if (text.length < 5) return setProblem("reasonNeeded");
    submit(() => work(text), success);
  }

  const problemText = problem === "reasonNeeded" ? t.reasonNeeded : problem === "noteTooShort" ? t.noteTooShort : problem ? te[problem] : null;
  const error = problemText ? <FormMessage tone="error">{problemText}</FormMessage> : null;
  const busy = pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null;

  /** One per sheet: all sheets stay in the DOM, so their ids must differ. */
  const reasonField = (sheet: SheetName, label: string, hint?: string) => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${sheet}-reason`} className="text-sm font-semibold">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-${sheet}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
      <textarea
        id={`${id}-${sheet}-reason`}
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setProblem(null);
        }}
        aria-describedby={hint ? `${id}-${sheet}-hint` : undefined}
        className={textareaClass}
      />
    </div>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
      <h2 id={`${id}-title`} className="font-semibold">
        {t.actionsTitle}
      </h2>

      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t[done]}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        {status === "pending_review" && may.approve ? (
          <Button variant="success" onClick={() => show("approve")} disabled={!hydrated} block>
            <CheckCircle2 aria-hidden="true" />
            {t.approve}
          </Button>
        ) : null}
        {status === "pending_review" && may.reject ? (
          <Button variant="outline" onClick={() => show("reject")} disabled={!hydrated} block className="text-red-600">
            <XCircle aria-hidden="true" />
            {t.reject}
          </Button>
        ) : null}
        {status === "approved" && may.suspend ? (
          <Button variant="outline" onClick={() => show("suspend")} disabled={!hydrated} block className="text-red-600">
            <PauseCircle aria-hidden="true" />
            {t.suspend}
          </Button>
        ) : null}
        {status === "suspended" && may.suspend ? (
          <Button onClick={() => show("reinstate")} disabled={!hydrated} block>
            <PlayCircle aria-hidden="true" />
            {t.reinstate}
          </Button>
        ) : null}
        {status === "rejected" ? <p className="text-sm text-ink-muted">{t.rejectedInfo}</p> : null}
      </div>

      <Sheet open={open === "approve"} onClose={() => setOpen(null)} title={t.approveTitle} closeLabel={t.close}>
        <p className="text-sm">{fmt(t.approveBody, { name })}</p>
        {error}
        <Button variant="success" block disabled={pending} onClick={() => submit(() => approvePartnerAction(mechanicId), "doneApproved")}>
          {busy}
          {t.approveConfirm}
        </Button>
      </Sheet>

      <Sheet open={open === "reject"} onClose={() => setOpen(null)} title={t.rejectTitle} closeLabel={t.close}>
        {reasonField("reject", t.reasonLabel, t.reasonHint)}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t.redoLabel}</legend>
          {documents.length === 0 ? <p className="text-sm text-ink-muted">{t.redoNone}</p> : null}
          {documents.map((d) => (
            <label key={d.type} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 has-checked:border-navy-700 has-checked:bg-navy-50">
              <input
                type="checkbox"
                checked={redo.includes(d.type)}
                onChange={(e) => setRedo((list) => (e.target.checked ? [...list, d.type] : list.filter((x) => x !== d.type)))}
                className="size-5 accent-navy-700"
              />
              <span className="text-sm">{d.label}</span>
            </label>
          ))}
        </fieldset>
        {error}
        <Button
          block
          disabled={pending}
          variant="danger"
          onClick={() => withReason((text) => rejectPartnerAction(mechanicId, text, redo), "doneRejected")}
        >
          {busy}
          {t.rejectConfirm}
        </Button>
      </Sheet>

      <Sheet open={open === "suspend"} onClose={() => setOpen(null)} title={t.suspendTitle} closeLabel={t.close}>
        <p className="text-sm">{t.suspendBody}</p>
        {reasonField("suspend", t.suspendReasonLabel)}
        {error}
        <Button
          block
          disabled={pending}
          variant="danger"
          onClick={() => withReason((text) => suspendPartnerAction(mechanicId, text), "doneSuspended")}
        >
          {busy}
          {t.suspendConfirm}
        </Button>
      </Sheet>

      <Sheet open={open === "reinstate"} onClose={() => setOpen(null)} title={t.reinstateTitle} closeLabel={t.close}>
        <p className="text-sm">{t.reinstateBody}</p>
        {reasonField("reinstate", t.noteLabel)}
        {error}
        <Button
          block
          disabled={pending}
          onClick={() => {
            const note = reason.trim();
            if (note && note.length < 5) return setProblem("noteTooShort");
            submit(() => reinstatePartnerAction(mechanicId, note), "doneReinstated");
          }}
        >
          {busy}
          {t.reinstateConfirm}
        </Button>
      </Sheet>
    </section>
  );
}
