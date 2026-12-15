"use client";

import { useActionState, useId } from "react";
import Link from "next/link";
import { saveProfileAction, type OnboardingState } from "@/app/[locale]/login/actions";
import { Button } from "@/components/ui/button";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";
import { FormMessage } from "./form-message";
import { MessageChoiceFields } from "@/components/legal/message-choice-fields";
import type { MessageChoices } from "@/lib/privacy/message-choices";

type Strings = Messages["onboarding"];

/**
 * Name + consent (P1-T04, guides/05 §5), then the optional message choices (P8-T01, §5.2) for
 * customers and partners. Server-validated; works without JavaScript.
 */
export function ProfileForm({
  t,
  locale,
  next,
  defaultName,
  choices,
  tChoices,
}: {
  t: Strings;
  locale: string;
  next: string | null;
  defaultName: string;
  /** null for staff, who aren't asked. */
  choices: { partner: boolean; initial: MessageChoices } | null;
  tChoices: Messages["choices"];
}) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(saveProfileAction, {
    error: null,
  });
  const id = useId();
  const nameError = state.error === "nameRequired";
  const consentError = state.error === "consentRequired";

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {next ? <input type="hidden" name="next" value={next} /> : null}

      <div className="space-y-1.5">
        <label htmlFor={`${id}-name`} className="block text-sm font-semibold text-ink">
          {t.nameLabel}
        </label>
        <input
          id={`${id}-name`}
          name="fullName"
          type="text"
          autoComplete="name"
          enterKeyHint="next"
          maxLength={120}
          required
          autoFocus
          defaultValue={state.values?.fullName ?? defaultName}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={nameError ? `${id}-name-error ${id}-name-help` : `${id}-name-help`}
          className={cn(
            "h-14 w-full rounded-[10px] border-2 bg-surface px-3 text-lg text-ink outline-none focus:border-navy-700",
            nameError ? "border-red-600" : "border-border",
          )}
        />
        <p id={`${id}-name-help`} className="text-sm text-ink-muted">
          {t.nameHelp}
        </p>
        {nameError ? (
          <FormMessage id={`${id}-name-error`} tone="error">
            {t.errors.nameRequired}
          </FormMessage>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label
          className={cn(
            "flex cursor-pointer items-start gap-3 rounded-[10px] border-2 bg-surface p-3",
            consentError ? "border-red-600" : "border-border",
          )}
        >
          <input
            name="consent"
            type="checkbox"
            required
            defaultChecked={state.values?.consent ?? false}
            aria-invalid={consentError ? true : undefined}
            aria-describedby={consentError ? `${id}-consent-error` : undefined}
            className="mt-0.5 size-5 shrink-0 accent-navy-700"
          />
          <span className="text-sm text-ink">
            {t.consentBefore}
            <Link
              href={`/${locale}/privacy`}
              target="_blank"
              prefetch={false}
              className="font-semibold text-navy-700 underline"
            >
              {t.consentLink}
            </Link>
            {t.consentAfter}
          </span>
        </label>
        {consentError ? (
          <FormMessage id={`${id}-consent-error`} tone="error">
            {t.errors.consentRequired}
          </FormMessage>
        ) : null}
      </div>

      {choices ? (
        <MessageChoiceFields
          partner={choices.partner}
          initial={state.values ? { marketing: state.values.marketing, whatsapp: state.values.whatsapp } : choices.initial}
          t={tChoices}
        />
      ) : null}

      {state.error === "generic" ? <FormMessage tone="error">{t.errors.generic}</FormMessage> : null}

      <Button type="submit" variant="cta" size="lg" block disabled={pending} aria-busy={pending}>
        {pending ? t.saving : t.continue}
      </Button>
    </form>
  );
}
