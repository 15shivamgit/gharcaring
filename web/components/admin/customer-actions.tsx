"use client";

import { useRef, useState, useTransition } from "react";
import { Ban, CheckCircle2, Plus, ShieldCheck, X } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { DeniedResult } from "@/lib/auth/admin-action";
import type { CustomerActionResult } from "@/lib/actions/admin-customers";
import { BUILTIN_TAGS, MAX_TAGS, NOTE_MAX_LENGTH, REASON_MAX_LENGTH, REASON_MIN_LENGTH, normaliseTag } from "@/lib/validation/customer";
import { fmt } from "@/lib/i18n/format";
import { tagLabel } from "@/lib/admin/customer-filters";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";

/*
 * Staff actions on a customer's profile (AC-T05, 09 §6.2): tags, internal notes, block / unblock.
 * The server actions check the permission and city again, write the audit rows and refresh the
 * page, so the saved state comes back through the props.
 */

type Result = CustomerActionResult | DeniedResult;
type Labels = Messages["admin"]["cu"];
type Errors = Messages["errors"];

/** The error text for a failed action (unknown codes → the generic one). */
function errorText(result: Extract<Result, { ok: false }>, te: Errors): string {
  return result.code in te ? te[result.code as keyof Errors] : te.generic;
}

/** Runs one action at a time; `onDone` gets the result, a thrown call becomes "network"/"generic". */
function useRunner(te: Errors) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  function run(work: () => Promise<Result>, onOk: () => void) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) onOk();
        else setError(errorText(result, te));
      } catch {
        setError(navigator.onLine ? te.generic : te.network);
      } finally {
        busy.current = false;
      }
    });
  }
  return { pending, error, setError, run };
}

export function CustomerTags({
  customerId,
  tags,
  canEdit,
  action,
  t,
  te,
}: {
  customerId: string;
  tags: string[];
  canEdit: boolean;
  action: (customerId: string, tags: string[]) => Promise<Result>;
  t: Labels;
  te: Errors;
}) {
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const { pending, error, setError, run } = useRunner(te);

  function save(next: string[]) {
    setSaved(false);
    run(
      () => action(customerId, next),
      () => {
        setDraft("");
        setSaved(true);
      },
    );
  }

  function add(raw: string) {
    const tag = normaliseTag(raw);
    if (!tag) return setError(t.tagInvalid);
    if (tags.includes(tag)) return setDraft("");
    if (tags.length >= MAX_TAGS) return setError(t.tagLimit);
    save([...tags, tag]);
  }

  const suggestions = BUILTIN_TAGS.filter((tag) => !tags.includes(tag));

  return (
    <div className="space-y-2" data-testid="customer-tags">
      {tags.length === 0 ? (
        <p className="text-sm text-ink-muted">{t.noTags}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag} className="inline-flex items-center gap-1 rounded-full bg-navy-50 py-0.5 pr-1 pl-2.5 text-xs font-semibold text-navy-700">
              {tagLabel(tag, t)}
              {canEdit ? (
                <button
                  type="button"
                  aria-label={fmt(t.removeTag, { tag: tagLabel(tag, t) })}
                  disabled={pending}
                  onClick={() => save(tags.filter((x) => x !== tag))}
                  className="rounded-full p-0.5 hover:bg-navy-100"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit ? (
        <>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              add(draft);
            }}
          >
            <label className="min-w-0 flex-1">
              <span className="sr-only">{t.addTag}</span>
              <input
                value={draft}
                maxLength={40}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                }}
                placeholder={t.tagPlaceholder}
                className="h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none"
              />
            </label>
            <Button type="submit" variant="outline" size="sm" className="h-10" disabled={pending || !draft.trim()}>
              <Plus aria-hidden="true" />
              {t.tagAdd}
            </Button>
          </form>
          {suggestions.length > 0 ? (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
              {t.suggestions}:
              {suggestions.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  disabled={pending}
                  onClick={() => add(tag)}
                  className="rounded-full border border-border px-2 py-0.5 font-semibold text-navy-700 hover:bg-navy-50"
                >
                  + {tagLabel(tag, t)}
                </button>
              ))}
            </p>
          ) : null}
        </>
      ) : null}
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved && !error ? (
        <p role="status" className="text-xs font-semibold text-green-700">
          {t.tagsSaved}
        </p>
      ) : null}
    </div>
  );
}

export function CustomerNoteForm({
  customerId,
  action,
  t,
  te,
}: {
  customerId: string;
  action: (customerId: string, body: string) => Promise<Result>;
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
          () => action(customerId, body),
          () => {
            setBody("");
            setSaved(true);
          },
        );
      }}
    >
      <label htmlFor="customer-note" className="block text-sm font-semibold">
        {t.noteLabel}
      </label>
      <textarea
        id="customer-note"
        rows={3}
        maxLength={NOTE_MAX_LENGTH}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          setSaved(false);
        }}
        placeholder={t.notePlaceholder}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none"
      />
      <div className="flex items-center justify-between gap-2">
        <Button type="submit" variant="outline" size="sm" disabled={pending || !body.trim()}>
          {pending ? t.saving : t.noteSave}
        </Button>
        <span className="text-xs text-ink-muted tabular-nums">{fmt(t.counter, { count: body.length, max: NOTE_MAX_LENGTH })}</span>
      </div>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {saved ? (
        <p role="status" className="flex items-center gap-1 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {t.noteSaved}
        </p>
      ) : null}
    </form>
  );
}

export function CustomerBlockButton({
  customerId,
  blocked,
  action,
  t,
  te,
}: {
  customerId: string;
  blocked: boolean;
  action: (customerId: string, blocked: boolean, reason: string) => Promise<Result>;
  t: Labels;
  te: Errors;
}) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<"blockedDone" | "unblockedDone" | null>(null);
  const { pending, error, setError, run } = useRunner(te);

  return (
    <div className="space-y-2">
      {done ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          {t[done]}
        </p>
      ) : null}
      {blocked ? (
        <Button
          variant="outline"
          block
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          <ShieldCheck aria-hidden="true" />
          {t.unblock}
        </Button>
      ) : (
        <Button
          variant="ghost"
          block
          className="text-red-600 hover:bg-red-50"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          <Ban aria-hidden="true" />
          {t.block}
        </Button>
      )}
      <ConfirmWithReason
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={(reason) =>
          run(
            () => action(customerId, !blocked, reason),
            () => {
              setOpen(false);
              setDone(blocked ? "unblockedDone" : "blockedDone");
            },
          )
        }
        title={blocked ? t.unblockTitle : t.blockTitle}
        body={blocked ? t.unblockBody : t.blockBody}
        reasonLabel={t.reasonLabel}
        reasonNeeded={t.reasonNeeded}
        confirmLabel={blocked ? t.unblockConfirm : t.blockConfirm}
        keepLabel={t.keep}
        pendingLabel={t.saving}
        closeLabel={t.close}
        pending={pending}
        error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
        minLength={REASON_MIN_LENGTH}
        maxLength={REASON_MAX_LENGTH}
      />
    </div>
  );
}
