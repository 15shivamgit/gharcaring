"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ExternalLink, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { acceptConsentAction } from "@/lib/actions/consent";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { readMessageChoices, type MessageChoices } from "@/lib/privacy/message-choices";
import { MessageChoiceFields } from "./message-choice-fields";

/**
 * The re-consent sheet (AC-T11, 09 §7.3): over every app page until the user accepts the changed
 * pages, or signs out. It can't be dismissed (Escape is ignored, no close button). It also asks the
 * optional message choices, ticked as they are now (P8-T01, guides/05 §5.2).
 */
export function ConsentSheet({
  pages,
  locale,
  partner,
  choices,
  t,
  tChoices,
}: {
  pages: { href: string; title: string }[];
  locale: string;
  partner: boolean;
  choices: MessageChoices;
  t: Messages["consent"];
  tChoices: Messages["choices"];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal(); // effects run twice in development
  }, []);

  function agree() {
    setFailed(false);
    const picked = readMessageChoices(new FormData(form.current!));
    start(async () => {
      try {
        const result = await acceptConsentAction(picked);
        if (!result.ok) setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
      className="mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-(--radius-lg) bg-surface p-5 text-ink backdrop:bg-ink/60 dark:backdrop:bg-navy-900/80 sm:m-auto sm:max-w-md sm:rounded-(--radius-lg)"
      data-testid="consent-sheet"
    >
      <div className="space-y-4">
        <h2 id={titleId} className="text-xl font-bold">
          {t.title}
        </h2>
        <p className="text-ink">{t.body}</p>
        <ul className="space-y-2">
          {pages.map((page) => (
            <li key={page.href}>
              <Link href={page.href} target="_blank" prefetch={false} className="inline-flex items-center gap-1.5 font-semibold text-navy-700 underline">
                {page.title}
                <ExternalLink aria-hidden="true" className="size-4" />
                <span className="sr-only">{t.newTab}</span>
              </Link>
            </li>
          ))}
        </ul>
        <form ref={form} onSubmit={(event) => event.preventDefault()}>
          <MessageChoiceFields partner={partner} initial={choices} t={tChoices} />
        </form>
        {failed ? <FormMessage tone="error">{t.failed}</FormMessage> : null}
        <div className="flex flex-col gap-2">
          <Button block onClick={agree} disabled={pending} data-testid="consent-agree">
            {pending ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : null}
            {t.agree}
          </Button>
          <SignOutButton locale={locale} label={t.signOut} variant="ghost" block />
        </div>
      </div>
    </dialog>
  );
}
