"use client";

import { useActionState, useId } from "react";
import { Trash2 } from "lucide-react";
import { deleteAccountAction, type DeleteAccountState } from "@/lib/actions/account";
import { clearStartCodes } from "@/lib/booking/start-codes";
import { clearSavedBookings } from "@/lib/offline/bookings";
import { pushOwner } from "@/lib/push/client";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import type { Messages } from "@/lib/i18n/messages";

/**
 * "I understand" + the red Delete button (P8-T02). A plain form post, so it works without
 * JavaScript; with it, this phone's saved start codes and bookings go too, as on sign-out.
 * A refusal from the server (a booking started meanwhile) shows its message here.
 */
export type DeleteErrors = Pick<Messages["errors"], "ACTIVE_BOOKING" | "BALANCE_OPEN" | "generic">;

export function DeleteAccountForm({ locale, t, errors }: { locale: string; t: Messages["account"]; errors: DeleteErrors }) {
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(deleteAccountAction, { code: null });
  const id = useId();
  const message =
    state.code === "VALIDATION"
      ? t.understandError
      : state.code === "ACTIVE_BOOKING" || state.code === "BALANCE_OPEN"
        ? errors[state.code]
        : state.code
          ? errors.generic
          : null;

  return (
    <form
      action={action}
      onSubmit={() => {
        clearStartCodes();
        clearSavedBookings();
        pushOwner.clear();
      }}
      className="space-y-4"
      data-testid="delete-account-form"
    >
      <input type="hidden" name="locale" value={locale} />
      <label className="flex items-start gap-3 text-ink">
        <input
          type="checkbox"
          name="understand"
          value="yes"
          required
          aria-describedby={message ? `${id}-error` : undefined}
          className="mt-1 size-5 shrink-0 accent-red-600"
        />
        <span>{t.understand}</span>
      </label>
      {message ? (
        <FormMessage id={`${id}-error`} tone="error">
          {message}
        </FormMessage>
      ) : null}
      <Button type="submit" variant="danger" block disabled={pending} aria-busy={pending}>
        <Trash2 aria-hidden="true" />
        {pending ? t.deleting : t.confirm}
      </Button>
    </form>
  );
}
