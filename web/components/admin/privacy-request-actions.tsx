"use client";

import { useState } from "react";
import { CheckCircle2, Trash2, XCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { PrivacyRequestType } from "@/lib/db/schema/enums";
import { PRIVACY_TEXT_MAX } from "@/lib/admin/privacy";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * The actions of an open privacy request (AC-T16, 09 §6.8): an export or a correction is marked
 * done (a correction needs what changed), a deletion deletes the account, any can be rejected with
 * the reason. The server actions check `privacy.requests` again and refresh the page.
 */

type Pr = Messages["admin"]["pr"];
type Act = (id: string, text: string) => Promise<RunnerResult>;

const area = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";

export function PrivacyRequestActions({
  id,
  type,
  completeAction,
  deleteAction,
  rejectAction,
  t,
  te,
}: {
  id: string;
  type: PrivacyRequestType;
  completeAction: Act;
  deleteAction: Act;
  rejectAction: Act;
  t: Pr;
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const { pending, error, run } = useRunner(te);
  const [note, setNote] = useState("");
  const [needed, setNeeded] = useState(false);
  const [dialog, setDialog] = useState<"delete" | "reject" | null>(null);
  const busy = pending || !hydrated;
  const noteRequired = type === "correct";

  // The two outcomes share one row: Mark done (or Delete account) and Reject.
  const reject = (
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setDialog("reject")}>
      <XCircle aria-hidden="true" />
      {t.reject}
    </Button>
  );

  return (
    <div className="space-y-4" data-testid="privacy-actions">
      {type !== "delete" ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (noteRequired && !note.trim()) return setNeeded(true);
            run(() => completeAction(id, note), () => setNote(""));
          }}
        >
          <label htmlFor="privacy-note" className="block text-sm font-semibold">
            {noteRequired ? t.whatChanged : t.note}
          </label>
          <textarea
            id="privacy-note"
            rows={3}
            maxLength={PRIVACY_TEXT_MAX}
            value={note}
            disabled={busy}
            aria-invalid={needed || undefined}
            onChange={(event) => {
              setNote(event.target.value);
              setNeeded(false);
            }}
            className={`${area} aria-invalid:border-red-600`}
          />
          {needed ? <FormMessage tone="error">{t.needText}</FormMessage> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={busy} aria-busy={pending}>
              <CheckCircle2 aria-hidden="true" />
              {pending ? t.saving : t.markDone}
            </Button>
            {reject}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" size="sm" disabled={busy} onClick={() => setDialog("delete")}>
            <Trash2 aria-hidden="true" />
            {t.deleteAccount}
          </Button>
          {reject}
        </div>
      )}

      {error && dialog === null ? <FormMessage tone="error">{error}</FormMessage> : null}

      {/* Mounted only while open: a closed native dialog stays in the DOM with its own labels. */}
      {dialog === "delete" ? (
        <ConfirmWithReason
          open
          onClose={() => setDialog(null)}
          onConfirm={(text) => run(() => deleteAction(id, text), () => setDialog(null))}
          title={t.deleteConfirm}
          body={t.deleteStep}
          reasonLabel={t.note}
          reasonNeeded={t.needText}
          confirmLabel={t.deleteAccount}
          keepLabel={t.cancel}
          pendingLabel={t.deleting}
          closeLabel={t.cancel}
          pending={pending}
          error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
          minLength={0}
          maxLength={PRIVACY_TEXT_MAX}
        />
      ) : null}
      {dialog === "reject" ? (
        <ConfirmWithReason
          open
          onClose={() => setDialog(null)}
          onConfirm={(text) => run(() => rejectAction(id, text), () => setDialog(null))}
          title={t.rejectConfirm}
          reasonLabel={t.rejectReason}
          reasonNeeded={t.needText}
          confirmLabel={t.reject}
          keepLabel={t.cancel}
          pendingLabel={t.saving}
          closeLabel={t.cancel}
          pending={pending}
          error={error ? <FormMessage tone="error">{error}</FormMessage> : null}
          maxLength={PRIVACY_TEXT_MAX}
        />
      ) : null}
    </div>
  );
}
