"use client";

import { useState } from "react";
import { CalendarClock, CheckCircle2, PhoneCall, RotateCcw, UserCheck, XCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { LeadStatus } from "@/lib/db/schema/enums";
import { fmt } from "@/lib/i18n/format";
import { CLOSE_REASON_MAX, CLOSE_REASON_MIN, LEAD_NOTE_MAX } from "@/lib/leads/constants";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * Staff actions on a lead (AC-T23, 09 §6.7b): assign, mark contacted / close / reopen, follow-up
 * time, notes; and "Unsubscribe" on the Subscribers screen. The server actions check the
 * permission and city again, write the audit rows and refresh the page, so the saved state comes
 * back through the props.
 */

type Labels = Messages["admin"]["ld"];
type Errors = Messages["errors"];

const field = "h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

function Saved({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700">
      <CheckCircle2 aria-hidden="true" className="size-4" />
      {text}
    </p>
  );
}

export function LeadAssign({
  leadId,
  assigneeId,
  meId,
  options,
  action,
  t,
  te,
}: {
  leadId: string;
  assigneeId: string | null;
  meId: string;
  options: { id: string; name: string | null }[];
  action: (leadId: string, assigneeId: string) => Promise<RunnerResult>;
  t: Labels;
  te: Errors;
}) {
  const [choice, setChoice] = useState(assigneeId ?? "");
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useRunner(te);
  const save = (to: string) => {
    setSaved(false);
    run(
      () => action(leadId, to),
      () => {
        setChoice(to);
        setSaved(true);
      },
    );
  };

  return (
    <div className="space-y-2" data-testid="lead-assign">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(choice);
        }}
      >
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t.assignee}</span>
          <select value={choice} onChange={(event) => setChoice(event.target.value)} className={field}>
            <option value="">{t.unassigned}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name ?? o.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline" size="sm" className="h-10" disabled={pending || choice === (assigneeId ?? "")}>
          {t.assignSave}
        </Button>
      </form>
      {assigneeId !== meId && options.some((o) => o.id === meId) ? (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => save(meId)}>
          <UserCheck aria-hidden="true" />
          {t.assignMe}
        </Button>
      ) : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved && !error ? <Saved text={t.assignSaved} /> : null}
    </div>
  );
}

export function LeadStatusControls({
  leadId,
  status,
  action,
  t,
  te,
}: {
  leadId: string;
  status: LeadStatus;
  action: (leadId: string, to: "contacted" | "closed", reason: string) => Promise<RunnerResult>;
  t: Labels;
  te: Errors;
}) {
  const [closing, setClosing] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const { pending, error, run } = useRunner(te);
  if (status === "converted") return null;
  const to = (next: "contacted" | "closed", reason: string, text: string) =>
    run(
      () => action(leadId, next, reason),
      () => {
        setClosing(false);
        setDone(text);
      },
    );

  return (
    <div className="space-y-2" data-testid="lead-status-controls">
      <div className="flex flex-wrap gap-2">
        {status === "closed" ? (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => to("contacted", "", t.reopened)}>
            <RotateCcw aria-hidden="true" />
            {t.reopen}
          </Button>
        ) : (
          <>
            {status !== "contacted" ? (
              <Button variant="outline" size="sm" disabled={pending} onClick={() => to("contacted", "", t.contactedDone)}>
                <PhoneCall aria-hidden="true" />
                {t.markContacted}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setClosing(true)}>
              <XCircle aria-hidden="true" />
              {t.close}
            </Button>
          </>
        )}
      </div>
      {error && !closing ? <FormMessage tone="error">{error}</FormMessage> : null}
      {done && !error ? <Saved text={done} /> : null}
      <ConfirmWithReason
        open={closing}
        onClose={() => setClosing(false)}
        onConfirm={(reason) => to("closed", reason, t.closedDone)}
        title={t.closeTitle}
        body={t.closeBody}
        reasonLabel={t.reasonLabel}
        reasonNeeded={fmt(t.reasonNeeded, { min: CLOSE_REASON_MIN })}
        confirmLabel={t.closeConfirm}
        keepLabel={t.keep}
        pendingLabel={t.saving}
        closeLabel={t.dialogClose}
        pending={pending}
        error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
        minLength={CLOSE_REASON_MIN}
        maxLength={CLOSE_REASON_MAX}
      />
    </div>
  );
}

export function LeadFollowUpForm({
  leadId,
  current,
  min,
  action,
  t,
  te,
}: {
  leadId: string;
  /** The saved follow-up as an India-time "YYYY-MM-DDTHH:mm", if any. */
  current: string | null;
  /** The earliest value the picker offers (now, India time). */
  min: string;
  action: (leadId: string, at: string) => Promise<RunnerResult>;
  t: Labels;
  te: Errors;
}) {
  const [at, setAt] = useState(current ?? "");
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useRunner(te);

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!at) return;
        setSaved(false);
        run(
          () => action(leadId, at),
          () => setSaved(true),
        );
      }}
    >
      <label htmlFor="lead-follow-up" className="block text-sm font-semibold">
        {t.followUpLabel}
      </label>
      <div className="flex gap-2">
        <input
          id="lead-follow-up"
          type="datetime-local"
          value={at}
          min={min}
          onChange={(event) => {
            setAt(event.target.value);
            setSaved(false);
          }}
          className={field}
        />
        <Button type="submit" variant="outline" size="sm" className="h-10" disabled={pending || !at}>
          <CalendarClock aria-hidden="true" />
          {t.followUpSave}
        </Button>
      </div>
      <p className="text-xs text-ink-muted">{t.followUpHelp}</p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved && !error ? <Saved text={t.followUpSaved} /> : null}
    </form>
  );
}

export function LeadNoteForm({
  leadId,
  action,
  t,
  te,
}: {
  leadId: string;
  action: (leadId: string, body: string) => Promise<RunnerResult>;
  t: Labels;
  te: Errors;
}) {
  const [body, setBody] = useState("");
  const [saved, setSaved] = useState(false);
  const { pending, error, run } = useRunner(te);

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!body.trim()) return;
        setSaved(false);
        run(
          () => action(leadId, body),
          () => {
            setBody("");
            setSaved(true);
          },
        );
      }}
    >
      <label htmlFor="lead-note" className="block text-sm font-semibold">
        {t.noteLabel}
      </label>
      <textarea
        id="lead-note"
        rows={3}
        maxLength={LEAD_NOTE_MAX}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          setSaved(false);
        }}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none"
      />
      <div className="flex items-center justify-between gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={pending || !body.trim()}>
          {pending ? t.saving : t.noteSave}
        </Button>
        <span className="text-xs text-ink-muted tabular-nums">{fmt(t.counter, { count: body.length, max: LEAD_NOTE_MAX })}</span>
      </div>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved ? <Saved text={t.noteSaved} /> : null}
    </form>
  );
}

export function UnsubscribeButton({
  subscriberId,
  label,
  action,
  t,
  te,
}: {
  subscriberId: string;
  /** Whose: "Unsubscribe 98•••••210". */
  label: string;
  action: (subscriberId: string) => Promise<RunnerResult>;
  t: Messages["admin"]["sub"];
  te: Errors;
}) {
  const [asking, setAsking] = useState(false);
  const { pending, error, run } = useRunner(te);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      {asking ? (
        <span className="inline-flex gap-2">
          <Button variant="danger" size="sm" className="h-9" disabled={pending} onClick={() => run(() => action(subscriberId), () => setAsking(false))}>
            {t.unsubscribeConfirm}
          </Button>
          <Button variant="ghost" size="sm" className="h-9" disabled={pending} onClick={() => setAsking(false)}>
            {t.keep}
          </Button>
        </span>
      ) : (
        <Button variant="outline" size="sm" className="h-9" aria-label={label} onClick={() => setAsking(true)}>
          {t.unsubscribe}
        </Button>
      )}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </span>
  );
}
