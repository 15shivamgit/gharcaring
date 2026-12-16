"use client";

import { useActionState, useId } from "react";
import { updateNameAction, type NameState } from "@/lib/actions/profile";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

/** Edit own name (P1-T06). Server-validated; works without JavaScript. */
export function NameForm({ defaultName, t }: { defaultName: string; t: Messages["profile"] }) {
  const [state, action, pending] = useActionState<NameState, FormData>(updateNameAction, { status: "idle" });
  const id = useId();
  const error = state.status === "error";

  return (
    <form action={action} className="space-y-2" noValidate>
      <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-ink">
        {t.nameLabel}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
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
            "h-12 w-full min-w-0 rounded-[10px] border-2 bg-surface px-3 text-lg text-ink outline-none focus:border-navy-700 sm:flex-1",
            error ? "border-red-600" : "border-border",
          )}
        />
        <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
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
  );
}
