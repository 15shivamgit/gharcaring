"use client";

import { useActionState, useId } from "react";
import { Pencil } from "lucide-react";
import { updateNameAction, type NameState } from "@/lib/actions/profile";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

/**
 * Edit own name (P1-T06) behind the profile card's **Edit name** disclosure. Server-validated;
 * works without JavaScript — after a save or an error the disclosure renders open, so the message
 * shows even on a full page reload. `children` (the login-number note) sits under the form.
 */
export function NameForm({ defaultName, t, children }: { defaultName: string; t: Messages["profile"]; children?: React.ReactNode }) {
  const [state, action, pending] = useActionState<NameState, FormData>(updateNameAction, { status: "idle" });
  const id = useId();
  const error = state.status === "error";

  return (
    <details className="mx-auto max-w-md" open={state.status !== "idle" || undefined} data-testid="edit-name">
      <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold text-navy-700 hover:bg-navy-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-700 [&::-webkit-details-marker]:hidden">
        <Pencil aria-hidden="true" className="size-4" />
        {t.editName}
      </summary>
      <div className="mt-4 space-y-3 rounded-(--radius-lg) bg-bg p-4 text-left">
        <form action={action} className="space-y-2" noValidate>
          <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-ink">
            {t.nameLabel}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
            <input
              id={`${id}-name`}
              name="fullName"
              type="text"
              autoComplete="name"
              maxLength={120}
              required
              defaultValue={state.fullName ?? defaultName}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={cn(
                "h-12 w-full min-w-0 rounded-[10px] border-2 bg-surface px-3 text-lg text-ink focus:border-navy-700 sm:flex-1 lg:flex-none",
                error ? "border-red-600" : "border-border",
              )}
            />
            <Button type="submit" variant="primary" disabled={pending} aria-busy={pending} className="w-full sm:w-auto lg:w-full">
              {pending ? t.saving : t.saveName}
            </Button>
          </div>
          {error ? (
            <FormMessage id={`${id}-error`} tone="error">
              {t.nameError}
            </FormMessage>
          ) : null}
          {state.status === "saved" ? <FormMessage tone="success">{t.nameSaved}</FormMessage> : null}
        </form>
        {children}
      </div>
    </details>
  );
}
