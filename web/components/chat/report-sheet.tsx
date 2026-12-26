"use client";

import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { reportChatMessageAction } from "@/lib/actions/chat";
import type { ThreadItem } from "@/lib/chat/thread";
import { chatReportReasons, type ChatReportReason } from "@/lib/db/schema/enums";
import { useRunner } from "@/components/admin/kit/use-runner";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils/cn";

type Props = {
  bookingId: string;
  /** The message to report; null = closed. */
  message: ThreadItem | null;
  onClose: () => void;
  onReported: (id: string) => void;
  t: Messages["chat"];
  te: Messages["errors"];
};

/** "Report this message" (P9-T13, 06 §19.5): the message quoted, one reason, and who will read it. */
export function ReportSheet({ message, onClose, t, ...rest }: Props) {
  return (
    <Sheet open={message !== null} onClose={onClose} title={t.report.title} closeLabel={t.report.close}>
      {message ? <ReportForm message={message} onClose={onClose} t={t} {...rest} /> : null}
    </Sheet>
  );
}

function ReportForm({ bookingId, message, onClose, onReported, t, te }: Props & { message: ThreadItem }) {
  const id = useId();
  const [reason, setReason] = useState<ChatReportReason | null>(null);
  // Removed meanwhile, or the technician's 7 days are over: there is nothing left to report.
  const { pending, error, setError, run } = useRunner({ ...te, NOT_FOUND: t.report.gone });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason) return setError(t.report.reasonNeeded);
    run(
      () => reportChatMessageAction(bookingId, { messageId: message.id, reason }),
      () => onReported(message.id),
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate data-testid="chat-report">
      <blockquote className="line-clamp-4 rounded-md bg-navy-50 p-3 text-sm whitespace-pre-wrap wrap-break-word">{message.text || t.photo}</blockquote>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t.report.legend}</legend>
        <div className="space-y-2">
          {chatReportReasons.map((r) => (
            <label
              key={r}
              className={cn(
                "flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] border-2 bg-surface px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-navy-700",
                reason === r ? "border-navy-700 bg-navy-50" : "border-border",
              )}
            >
              <input
                type="radio"
                name={`${id}-reason`}
                value={r}
                checked={reason === r}
                onChange={() => {
                  setReason(r);
                  setError(null);
                }}
                className="size-5 shrink-0 accent-navy-700"
              />
              <span className="text-sm">{t.report.reasons[r]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-xs text-ink-muted">{t.report.note}</p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="submit" variant="cta" block disabled={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.report.pending : t.report.submit}
        </Button>
        <Button variant="outline" block onClick={onClose} disabled={pending}>
          {t.report.cancel}
        </Button>
      </div>
    </form>
  );
}
