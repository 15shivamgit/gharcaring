"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { RotateCw, SendHorizontal } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { ErrorCode } from "@/lib/errors";
import { fmt } from "@/lib/i18n/format";
import { sendChatMessageAction } from "@/lib/actions/chat";
import { CHAT_COUNTER_FROM, CHAT_POLL_MS, CHAT_POLL_SLOW_MS, CHAT_QUIET_MS, CHAT_TEXT_MAX } from "@/lib/bookings/chat-rules";
import { groupByDay, lastStoredId, mergeMessages, pendingItem, setState, type ChatMessage, type ThreadItem } from "@/lib/chat/thread";
import { createVisiblePoller } from "@/lib/utils/visible-poller";
import { formatTimeIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";

/** The clock, outside render (only event handlers and the poll call it). */
const clock = () => Date.now();

/** The chat's own words for its refusals, else the shared ones (unknown → generic). */
function errorText(code: ErrorCode, t: Messages["chat"], te: Messages["errors"]): string {
  if (code in t.errors) return t.errors[code as keyof Messages["chat"]["errors"]];
  return code in te ? te[code as keyof Messages["errors"]] : te.generic;
}

type ReadAnswer = { open: boolean; messages: ChatMessage[]; readUpTo: string | null };

async function fetchChat(bookingId: string, after: string | null): Promise<ReadAnswer | "gone" | null> {
  const res = await fetch(`/api/bookings/${bookingId}/chat${after ? `?after=${after}` : ""}`, { cache: "no-store", headers: { accept: "application/json" } });
  if (res.status === 401 || res.status === 404) return "gone";
  if (!res.ok) return null;
  return (await res.json()) as ReadAnswer;
}

/**
 * The chat itself (P9-T11, 06 §19.2): the messages as bubbles under day lines, polled every 4 s
 * while on screen (15 s after a quiet minute), and the box to write in. Sending shows the bubble at
 * once; a failed one is tapped to retry with the same client id, so it is stored once.
 */
export function ChatThread({
  bookingId,
  audience,
  locale,
  t,
  te,
  onRead,
}: {
  bookingId: string;
  audience: "customer" | "technician";
  locale: Locale;
  t: Messages["chat"];
  te: Messages["errors"];
  /** The panel has read everything (the button's badge goes to 0). */
  onRead?: () => void;
}) {
  const [items, setItems] = useState<ThreadItem[]>([]);
  const [open, setOpen] = useState<boolean | null>(null);
  const [failedLoad, setFailedLoad] = useState(false);
  const [newFrom, setNewFrom] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<ErrorCode | null>(null);
  const itemsRef = useRef<ThreadItem[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const lastActivity = useRef(0);
  const loaded = useRef(false);

  const update = (next: (prev: ThreadItem[]) => ThreadItem[]) => {
    setItems((prev) => {
      const value = next(prev);
      itemsRef.current = value;
      return value;
    });
  };

  useEffect(() => {
    lastActivity.current = clock();
    const poller = createVisiblePoller({
      doc: document,
      everyMs: () => (clock() - lastActivity.current > CHAT_QUIET_MS ? CHAT_POLL_SLOW_MS : CHAT_POLL_MS),
      run: async () => {
        const answer = await fetchChat(bookingId, lastStoredId(itemsRef.current)).catch(() => null);
        if (answer === "gone") return poller.stop();
        if (!answer) return setFailedLoad(true);
        setFailedLoad(false);
        setOpen(answer.open);
        if (!loaded.current) {
          loaded.current = true;
          const firstNew = answer.messages.find((m) => m.from !== "me" && (answer.readUpTo === null || m.id > answer.readUpTo));
          setNewFrom(firstNew && answer.readUpTo !== null ? firstNew.id : null);
        } else {
          const theirs = answer.messages.filter((m) => m.from !== "me");
          if (theirs.length) {
            lastActivity.current = clock();
            setAnnounce(fmt(t.newMessage, { text: theirs.at(-1)!.text }));
          }
        }
        if (answer.messages.length) update((prev) => mergeMessages(prev, answer.messages));
        onRead?.();
      },
    });
    return poller.stop;
  }, [bookingId, t.newMessage, onRead]);

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current!;
    list.scrollTop = list.scrollHeight;
  }, [items.length]);

  async function deliver(clientId: string, body: string) {
    update((prev) => setState(prev, clientId, "sending"));
    setError(null);
    const result = await sendChatMessageAction(bookingId, { text: body, clientId }).catch(() => null);
    if (result?.ok) {
      lastActivity.current = clock();
      update((prev) => mergeMessages(prev, [result.message]));
      return;
    }
    update((prev) => setState(prev, clientId, "failed"));
    if (result) {
      setError(result.code);
      if (result.code === "CHAT_CLOSED") setOpen(false);
    }
  }

  function send() {
    const body = text.trim();
    if (!body) return;
    const clientId = crypto.randomUUID();
    update((prev) => [...prev, pendingItem(clientId, body)]);
    setText("");
    void deliver(clientId, body);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Desktop: Enter sends, Shift+Enter is a new line. Phones (no fine pointer): Enter is a new line.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    event.preventDefault();
    send();
  }

  const groups = groupByDay(items, locale, { today: t.today, yesterday: t.yesterday });
  const closedLine = audience === "customer" ? t.closedCustomer : t.closedTechnician;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {/* Few messages sit at the bottom, next to the box, like any chat (no empty block under them). */}
      <div ref={listRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3" data-testid="chat-messages">
        <div className="mt-auto space-y-3">
        {open !== null && items.length === 0 ? (
          <p className="rounded-md bg-navy-50 p-3 text-sm text-ink-muted">{audience === "customer" ? t.empty : t.emptyTechnician}</p>
        ) : null}
        {groups.map((group) => (
          <div key={group.day} className="space-y-2">
            <p className="text-center text-xs font-semibold text-ink-muted">{group.label}</p>
            {group.items.map((item) => {
              const mine = item.from === "me";
              return (
                <div key={item.clientId ?? item.id} className="space-y-2">
                  {item.id === newFrom ? (
                    <p className="flex items-center gap-2 text-xs font-semibold text-orange-700">
                      <span aria-hidden="true" className="h-px flex-1 bg-orange-500" />
                      {t.newLine}
                      <span aria-hidden="true" className="h-px flex-1 bg-orange-500" />
                    </p>
                  ) : null}
                  <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[85%] rounded-(--radius-lg) px-3 py-2 text-sm",
                        mine ? "rounded-br-sm bg-navy-700 text-on-strong" : "rounded-bl-sm bg-navy-50 text-ink",
                      )}
                      data-testid={mine ? "chat-mine" : "chat-theirs"}
                    >
                      <span className="sr-only">{mine ? t.you : item.from === "technician" ? t.technician : t.customer}: </span>
                      <p className="whitespace-pre-wrap wrap-break-word">{item.text}</p>
                      {item.state === "failed" ? (
                        <button
                          type="button"
                          onClick={() => void deliver(item.clientId!, item.text)}
                          className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold underline"
                        >
                          <RotateCw aria-hidden="true" className="size-3.5" />
                          {t.failed}
                        </button>
                      ) : (
                        <p className={cn("mt-0.5 text-right text-xs", mine ? "opacity-80" : "text-ink-muted")}>
                          {item.state === "sending" ? t.sending : formatTimeIST(item.sentAt, locale)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {failedLoad ? <p className="text-center text-xs text-ink-muted">{t.loadFailed}</p> : null}
        </div>
      </div>

      <div className="border-t border-border p-3">
        {open === false ? (
          <p className="rounded-md bg-navy-50 p-3 text-center text-sm font-medium text-navy-700" data-testid="chat-closed">
            {closedLine}
          </p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            className="space-y-1"
          >
            {error && error !== "CHAT_CLOSED" ? (
              <p role="alert" className="text-xs font-medium text-red-600">
                {errorText(error, t, te)}
              </p>
            ) : null}
            <div className="flex items-end gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">{t.label}</span>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={onKeyDown}
                  rows={1}
                  maxLength={CHAT_TEXT_MAX}
                  placeholder={t.placeholder}
                  disabled={open === null}
                  className="block max-h-32 min-h-11 w-full resize-none rounded-md border border-border bg-surface px-3 py-2.5 text-base field-sizing-content focus-visible:outline-2 focus-visible:outline-navy-700"
                />
              </label>
              <button
                type="submit"
                disabled={open === null || text.trim() === ""}
                aria-label={t.send}
                className="grid size-11 shrink-0 place-items-center rounded-full bg-orange-500 text-on-accent hover:brightness-95 disabled:opacity-50"
              >
                <SendHorizontal aria-hidden="true" className="size-5" />
              </button>
            </div>
            {text.length >= CHAT_COUNTER_FROM ? (
              <p className="text-right text-xs text-ink-muted">{fmt(t.counter, { count: text.length, max: CHAT_TEXT_MAX })}</p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
}
