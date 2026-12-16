"use client";

import { useState } from "react";
import { CheckCircle2, PlayCircle, RotateCcw } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { ComplaintStatus } from "@/lib/db/schema/enums";
import { fmt } from "@/lib/i18n/format";
import { COMPLAINT_TEXT_MAX, COMPLAINT_TEXT_MIN } from "@/lib/complaints/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * Staff actions on a complaint (P8-T03, 06 §15): start, resolve with a note for the customer,
 * reopen with a reason, and internal notes. The server actions check `complaint.manage` and the
 * city again and refresh the page, so the new status and timeline come back through the props.
 */

type Labels = Messages["admin"]["cp"];
type Errors = Messages["errors"];
type Move = "start" | "resolve" | "reopen";

const area = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

function Saved({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700">
      <CheckCircle2 aria-hidden="true" className="size-4" />
      {text}
    </p>
  );
}

function TextForm({
  id,
  label,
  help,
  min,
  submit,
  icon,
  disabled,
  onSubmit,
  t,
}: {
  id: string;
  label: string;
  help?: string;
  min: number;
  submit: string;
  icon?: React.ReactNode;
  disabled: boolean;
  onSubmit: (text: string, clear: () => void) => void;
  t: Labels;
}) {
  const [text, setText] = useState("");
  const ready = text.trim().length >= min;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSubmit(text, () => setText(""));
      }}
    >
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      <textarea id={id} rows={3} maxLength={COMPLAINT_TEXT_MAX} value={text} onChange={(event) => setText(event.target.value)} className={area} aria-describedby={help ? `${id}-help` : undefined} />
      {help ? (
        <p id={`${id}-help`} className="text-xs text-ink-muted">
          {help}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={disabled || !ready}>
          {icon}
          {submit}
        </Button>
        <span className="text-xs text-ink-muted tabular-nums">{fmt(t.counter, { count: text.length, max: COMPLAINT_TEXT_MAX })}</span>
      </div>
    </form>
  );
}

export function ComplaintActions({
  complaintId,
  status,
  moveAction,
  noteAction,
  t,
  te,
}: {
  complaintId: string;
  status: ComplaintStatus;
  moveAction: (complaintId: string, move: Move, note: string) => Promise<RunnerResult>;
  noteAction: (complaintId: string, note: string) => Promise<RunnerResult>;
  t: Labels;
  te: Errors;
}) {
  const hydrated = useHydrated();
  const [done, setDone] = useState<string | null>(null);
  const { pending, error, run } = useRunner(te);
  const busy = pending || !hydrated;
  const move = (to: Move, note: string, text: string, clear?: () => void) => {
    setDone(null);
    run(
      () => moveAction(complaintId, to, note),
      () => {
        clear?.();
        setDone(text);
      },
    );
  };

  return (
    <div className="space-y-4" data-testid="complaint-actions">
      {status === "open" ? (
        <Button variant="primary" size="sm" disabled={busy} onClick={() => move("start", "", t.started)}>
          <PlayCircle aria-hidden="true" />
          {t.start}
        </Button>
      ) : null}
      {status === "resolved" ? (
        <TextForm
          id="complaint-reopen"
          label={t.reopenLabel}
          min={1}
          submit={t.reopen}
          icon={<RotateCcw aria-hidden="true" />}
          disabled={busy}
          onSubmit={(text, clear) => move("reopen", text, t.reopenedDone, clear)}
          t={t}
        />
      ) : (
        <TextForm
          id="complaint-resolve"
          label={t.resolveLabel}
          help={fmt(t.resolveHelp, { min: COMPLAINT_TEXT_MIN })}
          min={COMPLAINT_TEXT_MIN}
          submit={t.resolve}
          icon={<CheckCircle2 aria-hidden="true" />}
          disabled={busy}
          onSubmit={(text, clear) => move("resolve", text, t.resolvedDone, clear)}
          t={t}
        />
      )}
      <hr className="border-border" />
      <TextForm
        id="complaint-note"
        label={t.noteLabel}
        help={t.noteHelp}
        min={1}
        submit={t.addNote}
        disabled={busy}
        onSubmit={(text, clear) => {
          setDone(null);
          run(
            () => noteAction(complaintId, text),
            () => {
              clear();
              setDone(t.noteAdded);
            },
          );
        }}
        t={t}
      />
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {done && !error ? <Saved text={done} /> : null}
    </div>
  );
}
