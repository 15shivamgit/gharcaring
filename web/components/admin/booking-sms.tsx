"use client";

import { useId, useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2, MessageSquareText } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { SmsTemplate } from "@/lib/sms/templates";
import { adminResendSmsAction } from "@/lib/actions/admin-bookings";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/**
 * "Send SMS again" on the staff booking page (P6-T10, 09 §6.1): the booking's status SMS that fit
 * its status now, to the customer. `templates` is decided on the server; the service checks again.
 * A sent SMS shows in the timeline ("SMS sent").
 */
export function BookingSms({
  bookingId,
  templates,
  ready,
  t,
  te,
}: {
  bookingId: string;
  templates: SmsTemplate[];
  /** Templates this server can send (MSG91 key and template id set). */
  ready: SmsTemplate[];
  t: Messages["admin"]["sms"];
  te: Messages["errors"];
}) {
  const id = useId();
  if (templates.length === 0) return null;
  const usable = templates.filter((x) => ready.includes(x));

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="booking-sms">
      <h2 id={`${id}-title`} className="flex items-center gap-2 font-semibold">
        <MessageSquareText aria-hidden="true" className="size-4 text-navy-700" />
        {t.title}
      </h2>
      {usable.length === 0 ? <p className="text-sm text-ink-muted">{t.notReady}</p> : <ResendForm bookingId={bookingId} usable={usable} t={t} te={te} />}
    </section>
  );
}

function ResendForm({ bookingId, usable, t, te }: { bookingId: string; usable: SmsTemplate[]; t: Messages["admin"]["sms"]; te: Messages["errors"] }) {
  const id = useId();
  const [template, setTemplate] = useState<SmsTemplate>(usable[0]!);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function send() {
    if (sending.current) return;
    sending.current = true;
    setDone(false);
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await adminResendSmsAction(bookingId, template);
        if (result.ok) setDone(true);
        else setProblem(result.code in te ? te[result.code as keyof Messages["errors"]] : te.generic);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <>
      <p className="text-xs text-ink-muted">{t.hint}</p>
      <label htmlFor={`${id}-template`} className="block text-sm font-medium">
        {t.pick}
      </label>
      <select
        id={`${id}-template`}
        value={template}
        onChange={(e) => {
          setTemplate(e.target.value as SmsTemplate);
          setDone(false);
          setProblem(null);
        }}
        className="h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none"
      >
        {usable.map((x) => (
          <option key={x} value={x}>
            {t.templates[x]}
          </option>
        ))}
      </select>
      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t.queued}
        </p>
      ) : null}
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      <Button variant="outline" block disabled={pending} aria-busy={pending} onClick={send}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.sending : t.send}
      </Button>
    </>
  );
}
