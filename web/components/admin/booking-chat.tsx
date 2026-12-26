"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, MessageCircle, RefreshCw } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { checkChatReportAction, hideChatMessageAction, openBookingChatAction, showChatMessageAction, type StaffChatResult } from "@/lib/actions/admin-chat";
import { CHAT_HIDE_REASON_MAX, CHAT_HIDE_REASON_MIN } from "@/lib/bookings/chat-rules";
import { countOpenReports, isOpenReport, openAt, type StaffChatMessage } from "@/lib/chat/staff";
import { groupByDay } from "@/lib/chat/thread";
import { formatDateTimeIST, formatTimeIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { ConfirmWithReason } from "@/components/admin/kit/confirm-with-reason";
import { useRunner } from "@/components/admin/kit/use-runner";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";

const counted = (n: number, one: string, many: string) => (n === 1 ? one : fmt(many, { n }));

/**
 * A booking's chat for staff (P9-T13, 06 §19.5), on the admin booking page. Closed at first, with
 * numbers only: reading it is an action of its own, and audited. Then every message with its marks
 * (hidden, reported, checked, deleted); `canModerate` adds Hide / Show again and Mark checked.
 */
export function BookingChat({
  bookingId,
  summary,
  canModerate,
  locale,
  t,
  words,
  te,
}: {
  bookingId: string;
  /** What the page knows without opening the chat. */
  summary: { messages: number; reported: number };
  canModerate: boolean;
  locale: Locale;
  t: Messages["admin"]["chat"];
  /** The chat panel's own words. */
  words: { list: string; today: string; yesterday: string; reasons: Messages["chat"]["report"]["reasons"] };
  te: Messages["errors"];
}) {
  const { pending, error, setError, run } = useRunner(te);
  const [messages, setMessages] = useState<StaffChatMessage[] | null>(null);
  /** The message to show after a load; a new object each time, so loading again jumps again. */
  const [jump, setJump] = useState<{ to: string | null } | null>(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!jump) return;
    const list = listRef.current!;
    list.focus({ preventScroll: true });
    // Inside the card only: the page stays where it is.
    const row = list.querySelector<HTMLElement>(`[data-message="${jump.to}"]`);
    if (row) list.scrollTop = row.offsetTop - 12;
  }, [jump]);

  /** Every action answers the chat as it is then. */
  function act(work: () => Promise<StaffChatResult>, after: (list: StaffChatMessage[]) => void) {
    setDone(null);
    run(
      async () => {
        const result = await work();
        if (result.ok) {
          setMessages(result.messages);
          after(result.messages);
        }
        return result;
      },
      () => {},
    );
  }

  const load = () => act(() => openBookingChatAction(bookingId), (list) => setJump({ to: openAt(list) }));

  function toggle(message: StaffChatMessage) {
    if (message.hidden) return act(() => showChatMessageAction(bookingId, message.id), () => setDone(t.done.show));
    setError(null);
    setDone(null);
    setHiding(message.id);
  }

  const total = messages ? messages.length : summary.messages;
  const reported = messages ? countOpenReports(messages) : summary.reported;
  const Icon = pending ? Loader2 : messages ? RefreshCw : MessageCircle;
  const problem = error ? <FormMessage tone="error">{error}</FormMessage> : null;

  return (
    <section id="chat" aria-labelledby="admin-chat" className="scroll-mt-20 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="admin-chat">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id="admin-chat" className="font-semibold">
            {t.title}
          </h2>
          <span className="text-sm text-ink-muted">{counted(total, t.countOne, t.countMany)}</span>
          {reported > 0 ? (
            <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600" data-testid="admin-chat-reports">
              {counted(reported, t.reportsOne, t.reportsMany)}
            </span>
          ) : null}
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={pending} className="max-sm:w-full">
          <Icon aria-hidden="true" className={cn(pending && "animate-spin")} />
          {messages ? t.reload : pending ? t.loading : t.open}
        </Button>
      </div>

      {messages ? (
        <div
          ref={listRef}
          role="group"
          aria-label={words.list}
          tabIndex={0}
          className="relative max-h-[min(36rem,70dvh)] space-y-3 overflow-y-auto rounded-md border border-border p-3 focus-visible:-outline-offset-2"
          data-testid="admin-chat-messages"
        >
          {groupByDay(messages, locale, words).map((group) => (
            <div key={group.day} className="space-y-2">
              <p className="text-center text-xs font-semibold text-ink-muted">{group.label}</p>
              <ul className="space-y-2">
                {group.items.map((m) => (
                  <li key={m.id} data-message={m.id} className={cn("flex items-center gap-1", m.side === "technician" && "flex-row-reverse")}>
                    <Message
                      m={m}
                      locale={locale}
                      t={t}
                      reasons={words.reasons}
                      check={
                        canModerate && isOpenReport(m) ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={pending}
                            onClick={() =>
                              act(
                                () => checkChatReportAction(bookingId, m.id),
                                () => {
                                  // The button goes with the open report: keep the keyboard in the list.
                                  listRef.current!.focus({ preventScroll: true });
                                  setDone(t.done.check);
                                },
                              )
                            }
                          >
                            {t.check}
                          </Button>
                        ) : null
                      }
                    />
                    {canModerate && !m.deleted ? (
                      <Button variant="ghost" size="sm" onClick={() => toggle(m)} disabled={pending} aria-haspopup={m.hidden ? undefined : "dialog"} className="shrink-0 max-sm:px-3">
                        {m.hidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                        <span className="max-sm:sr-only">{m.hidden ? t.show : t.hide}</span>
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink-muted">{t.intro}</p>
      )}

      {done ? <FormMessage tone="success">{done}</FormMessage> : null}
      {hiding ? null : problem}

      <ConfirmWithReason
        open={hiding !== null}
        onClose={() => setHiding(null)}
        onConfirm={(reason) =>
          act(
            () => hideChatMessageAction(bookingId, hiding, reason),
            () => {
              setHiding(null);
              setDone(t.done.hide);
            },
          )
        }
        title={t.hideTitle}
        body={t.hideBody}
        reasonLabel={t.reasonLabel}
        reasonNeeded={t.reasonNeeded}
        confirmLabel={t.hideConfirm}
        keepLabel={t.keep}
        pendingLabel={t.saving}
        closeLabel={t.close}
        pending={pending}
        error={problem}
        minLength={CHAT_HIDE_REASON_MIN}
        maxLength={CHAT_HIDE_REASON_MAX}
      />
    </section>
  );
}

/** One message: who and when, the words and the photo, then what happened to it. */
function Message({
  m,
  locale,
  t,
  reasons,
  check,
}: {
  m: StaffChatMessage;
  locale: Locale;
  t: Messages["admin"]["chat"];
  reasons: Messages["chat"]["report"]["reasons"];
  check: React.ReactNode;
}) {
  const at = (iso: string) => formatDateTimeIST(iso, locale);
  const name = m.name ?? t.sides[m.side];
  const open = isOpenReport(m);
  return (
    <div
      className={cn(
        "max-w-[85%] min-w-0 space-y-1 rounded-(--radius-lg) border px-3 py-2 text-sm",
        m.side === "technician" ? "bg-navy-50" : "bg-surface",
        open ? "border-red-600" : "border-border",
        m.hidden && "border-dashed",
      )}
      data-testid={`admin-chat-${m.side}`}
    >
      <p className="text-xs text-ink-muted">
        <span className="font-semibold text-ink">{name}</span> · {t.sides[m.side]} · {formatTimeIST(m.sentAt, locale)}
      </p>
      {m.photo ? (
        <a href={`/api/files/${m.photo.id}`} target="_blank" rel="noreferrer" aria-label={fmt(t.openPhoto, { name })} className="block w-fit max-w-full overflow-hidden rounded-md">
          {/* Private, session-checked file route. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/files/${m.photo.id}`} alt="" width={m.photo.width} height={m.photo.height} loading="lazy" decoding="async" className="block h-auto max-h-48 w-40 max-w-full bg-navy-100 object-cover" />
        </a>
      ) : null}
      {m.deleted ? <p className="text-ink-muted">{t.deleted}</p> : m.text ? <p className={cn("whitespace-pre-wrap wrap-break-word", m.hidden && "text-ink-muted")}>{m.text}</p> : null}
      {m.report ? (
        <p className={cn("text-xs font-medium", open ? "text-red-600" : "text-ink-muted")}>{fmt(t.reportedFor, { reason: reasons[m.report.reason], time: at(m.report.at) })}</p>
      ) : null}
      {m.report?.checkedAt ? <p className="text-xs text-ink-muted">{fmt(t.checkedBy, { name: m.report.checkedBy ?? "—", time: at(m.report.checkedAt) })}</p> : null}
      {m.hidden ? (
        <div className="text-xs text-ink-muted">
          <p className="font-medium">{fmt(t.hiddenBy, { name: m.hidden.by ?? "—", time: at(m.hidden.at) })}</p>
          <p className="wrap-break-word">{fmt(t.hiddenReason, { reason: m.hidden.reason })}</p>
        </div>
      ) : null}
      {check}
    </div>
  );
}
