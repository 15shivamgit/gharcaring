"use client";

import { useState } from "react";
import { KeyRound, UserCheck, UserX } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * A staff member's access (AC-T17, 09 §6.8): deactivate (reason; signed out at once) or reactivate,
 * and reset two-step sign-in for a lost phone (reason). The server actions check `staff.manage`
 * again and refresh the page.
 */

type Sf = Messages["admin"]["sf"];
type WithReason = (id: string, reason: string) => Promise<RunnerResult>;

export function StaffAccessActions({
  userId,
  isActive,
  mfaEnabled,
  deactivateAction,
  reactivateAction,
  resetMfaAction,
  t,
  te,
}: {
  userId: string;
  isActive: boolean;
  mfaEnabled: boolean;
  deactivateAction: WithReason;
  reactivateAction: (id: string) => Promise<RunnerResult>;
  resetMfaAction: WithReason;
  t: Sf;
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const { pending, error, run } = useRunner(te);
  const [dialog, setDialog] = useState<"deactivate" | "mfa" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const busy = pending || !hydrated;
  const dialogError = error ? <FormMessage tone="error">{error}</FormMessage> : null;

  return (
    <div className="space-y-3" data-testid="staff-actions">
      <div className="flex flex-wrap gap-2">
        {isActive ? (
          <Button variant="danger" size="sm" disabled={busy} onClick={() => setDialog("deactivate")}>
            <UserX aria-hidden="true" />
            {t.deactivate}
          </Button>
        ) : (
          <Button variant="success" size="sm" disabled={busy} onClick={() => run(() => reactivateAction(userId), () => setDone(t.reactivated))}>
            <UserCheck aria-hidden="true" />
            {t.reactivate}
          </Button>
        )}
        {mfaEnabled ? (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setDialog("mfa")}>
            <KeyRound aria-hidden="true" />
            {t.resetMfa}
          </Button>
        ) : null}
      </div>
      {error && dialog === null ? <FormMessage tone="error">{error}</FormMessage> : null}
      {done ? <FormMessage tone="success">{done}</FormMessage> : null}

      {/* Mounted only while open: a closed native dialog stays in the DOM with its own labels. */}
      {dialog === "deactivate" ? (
        <ConfirmWithReason
          open
          onClose={() => setDialog(null)}
          onConfirm={(reason) => run(() => deactivateAction(userId, reason), () => setDialog(null))}
          title={t.deactivateConfirm}
          body={t.deactivateBody}
          reasonLabel={t.reason}
          reasonNeeded={t.needReason}
          confirmLabel={t.deactivate}
          keepLabel={t.cancel}
          pendingLabel={t.deactivating}
          closeLabel={t.cancel}
          pending={pending}
          error={dialogError}
        />
      ) : null}
      {dialog === "mfa" ? (
        <ConfirmWithReason
          open
          onClose={() => setDialog(null)}
          onConfirm={(reason) =>
            run(
              () => resetMfaAction(userId, reason),
              () => {
                setDialog(null);
                setDone(t.resetDone);
              },
            )
          }
          title={t.resetMfaConfirm}
          body={t.resetMfaBody}
          reasonLabel={t.reason}
          reasonNeeded={t.needReason}
          confirmLabel={t.resetMfa}
          keepLabel={t.cancel}
          pendingLabel={t.resetting}
          closeLabel={t.cancel}
          pending={pending}
          error={dialogError}
        />
      ) : null}
    </div>
  );
}
