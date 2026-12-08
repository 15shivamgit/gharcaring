"use client";

import { useActionState } from "react";
import { House, Wrench, ChevronRight } from "lucide-react";
import { chooseRoleAction, type OnboardingState } from "@/app/[locale]/login/actions";
import type { Messages } from "@/lib/i18n/messages";
import { FormMessage } from "./form-message";

type Strings = Messages["onboarding"];

/**
 * Two big cards; each is a submit button so it works without JavaScript too. While partner sign-ups
 * are paused (AC-T07) the technician card is disabled and says so; the server refuses it anyway.
 */
export function RoleForm({ t, locale, next, partnersOpen = true }: { t: Strings; locale: string; next: string | null; partnersOpen?: boolean }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(chooseRoleAction, {
    error: null,
  });

  const cards = [
    { role: "customer", title: t.customerTitle, body: t.customerBody, Icon: House },
    { role: "mechanic", title: t.mechanicTitle, body: t.mechanicBody, Icon: Wrench },
  ] as const;

  return (
    <form action={action} className="space-y-3" aria-busy={pending}>
      <input type="hidden" name="locale" value={locale} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {cards.map(({ role, title, body, Icon }) => {
        const paused = role === "mechanic" && !partnersOpen;
        return (
        <button
          key={role}
          type="submit"
          name="role"
          value={role}
          disabled={pending || paused}
          aria-describedby={paused ? "partners-paused" : undefined}
          className="flex w-full items-center gap-4 rounded-[14px] border-2 border-border bg-surface p-4 text-left transition-colors hover:border-navy-700 hover:bg-navy-50 disabled:opacity-60"
        >
          <span className="grid size-14 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700">
            <Icon aria-hidden="true" className="size-7" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-ink">{title}</span>
            <span className="block text-sm text-ink-muted">{body}</span>
            {paused ? (
              <span id="partners-paused" className="mt-1 block text-sm font-semibold text-amber-800">
                {t.errors.partnersPaused}
              </span>
            ) : null}
          </span>
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
        </button>
        );
      })}
      {state.error ? <FormMessage tone="error">{t.errors[state.error]}</FormMessage> : null}
    </form>
  );
}
