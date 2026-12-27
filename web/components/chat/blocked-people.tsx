"use client";

import { useRef, useState } from "react";
import { Loader2, MessageCircleOff } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { removeChatBlockAction } from "@/lib/actions/chat";
import { useRunner } from "@/components/admin/kit/use-runner";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";

/** `since`: "Blocked on 27 Dec 2026 · booking GC2612-00041". */
export type BlockedPerson = { id: string; name: string; since: string };

/**
 * Whom this customer or technician blocked in the chat, each with **Unblock** (P9-T14, 06 §19.6;
 * ./blocked-section writes the rows). Nothing at all when there is nobody (and nobody was just unblocked).
 */
export function BlockedPeople({
  people,
  t,
  te,
}: {
  people: BlockedPerson[];
  t: { title: string; intro: string } & Pick<Messages["chat"]["block"], "unblock" | "unblockName" | "unblocking" | "undone">;
  te: Pick<Messages["errors"], "generic" | "network" | "UNAUTHENTICATED">;
}) {
  const { pending, error, run } = useRunner(te);
  const [working, setWorking] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  if (people.length === 0 && !done) return null;

  function unblock(person: BlockedPerson) {
    setWorking(person.id);
    setDone(null);
    run(
      () => removeChatBlockAction(person.id),
      () => {
        setDone(fmt(t.undone, { name: person.name }));
        // The button pressed goes with its row: keep the keyboard here.
        heading.current?.focus();
      },
    );
  }

  return (
    <section aria-labelledby="profile-blocked" className="space-y-2" data-testid="blocked-people">
      <h2 id="profile-blocked" ref={heading} tabIndex={-1} className="text-lg font-bold text-ink focus:outline-none">
        {t.title}
      </h2>
      <p role="status" className="text-sm font-medium text-green-700 empty:hidden">
        {done}
      </p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      {people.length > 0 ? (
        <>
          <p className="text-sm text-ink-muted">{t.intro}</p>
          <ul className="divide-y divide-border overflow-hidden rounded-(--radius-lg) border border-border bg-surface">
            {people.map((person) => {
              const busy = pending && working === person.id;
              return (
                <li key={person.id} className="flex items-center gap-3 px-4 py-3">
                  {/* On a phone the line under the name needs the room. */}
                  <span aria-hidden="true" className="hidden size-10 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700 sm:grid">
                    <MessageCircleOff className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold wrap-break-word">{person.name}</span>
                    <span className="block text-sm text-ink-muted">{person.since}</span>
                  </span>
                  <Button variant="outline" size="sm" onClick={() => unblock(person)} disabled={pending} aria-label={busy ? undefined : fmt(t.unblockName, { name: person.name })}>
                    {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
                    {busy ? t.unblocking : t.unblock}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
