"use client";

import { useActionState } from "react";
import { saveMessageChoicesAction, type MessageChoicesState } from "@/lib/actions/message-choices";
import type { Messages } from "@/lib/i18n/messages";
import type { MessageChoices } from "@/lib/privacy/message-choices";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { MessageChoiceFields } from "@/components/legal/message-choice-fields";

/** Profile → "Messages from GharCare" (P8-T01): withdraw or give message consent any time. */
export function MessageChoicesForm({ partner, initial, t }: { partner: boolean; initial: MessageChoices; t: Messages["choices"] }) {
  const [state, action, pending] = useActionState<MessageChoicesState, FormData>(saveMessageChoicesAction, { status: "idle" });
  const hydrated = useHydrated();
  return (
    <section className="space-y-3" data-testid="profile-message-choices">
      <form action={action}>
        <MessageChoiceFields partner={partner} initial={initial} t={t} showOptional={false} large>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" size="sm" disabled={!hydrated || pending} aria-busy={pending} data-testid="message-choices-save">
              {pending ? t.saving : t.save}
            </Button>
            {state.status === "saved" ? <FormMessage tone="success">{t.saved}</FormMessage> : null}
            {state.status === "error" ? <FormMessage tone="error">{t.failed}</FormMessage> : null}
          </div>
        </MessageChoiceFields>
      </form>
    </section>
  );
}
