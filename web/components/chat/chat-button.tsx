"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { CHAT_POLL_SLOW_MS } from "@/lib/bookings/chat-rules";
import type { ChatPeer } from "@/lib/chat/thread";
import { createVisiblePoller } from "@/lib/utils/visible-poller";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { ChatThread } from "./chat-thread";

/**
 * "Chat with {name}" (P9-T11, 06 §19.2) with the unread badge, opening the chat: a sheet on phones,
 * a panel at the right edge from sm. While the chat is closed the badge is polled every 15 s
 * (`?unread=1`); `startOpen` (`?chat=1`, a tapped notification) opens it with the page.
 */
export function ChatButton({
  bookingId,
  title,
  label,
  unread: initialUnread,
  startOpen = false,
  audience,
  peer,
  locale,
  t,
  te,
  className,
}: {
  bookingId: string;
  /** The panel's heading. */
  title: string;
  /** The button's text. */
  label: string;
  unread: number;
  startOpen?: boolean;
  audience: "customer" | "technician";
  /** Whom **Block** is about (P9-T14); null while the booking has no technician. */
  peer: ChatPeer | null;
  locale: Locale;
  t: Messages["chat"];
  te: Messages["errors"];
  className?: string;
}) {
  const [open, setOpen] = useState(startOpen);
  const [unread, setUnread] = useState(initialUnread);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (open) return;
    const poller = createVisiblePoller({
      doc: document,
      everyMs: CHAT_POLL_SLOW_MS,
      immediate: false,
      run: async () => {
        const res = await fetch(`/api/bookings/${bookingId}/chat?unread=1`, { cache: "no-store", headers: { accept: "application/json" } });
        if (res.status === 401 || res.status === 404) return poller.stop();
        if (res.ok) setUnread(((await res.json()) as { unread: number }).unread);
      },
    });
    return poller.stop;
  }, [bookingId, open]);

  const onRead = useCallback(() => setUnread(0), []);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "relative", className)} data-testid="chat-button">
        <MessageCircle aria-hidden="true" />
        {label}
        {unread > 0 ? (
          <span className="grid min-w-5 place-items-center rounded-full bg-orange-500 px-1.5 text-xs font-bold text-on-accent" data-testid="chat-unread">
            <span aria-hidden="true">{unread}</span>
            <span className="sr-only">, {fmt(t.unread, { count: unread })}</span>
          </span>
        ) : null}
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        onClose={(event) => {
          // React passes `close` up its tree (the browser doesn't): the photo viewer, the report or the
          // block sheet closing inside must not close the chat.
          if (event.target === ref.current) setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === ref.current) setOpen(false);
        }}
        className={cn(
          "mx-0 mt-auto mb-0 h-[85dvh] max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-(--radius-lg) bg-surface p-0 text-ink backdrop:bg-ink/50 dark:backdrop:bg-navy-900/80",
          "sm:my-0 sm:mr-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:w-md sm:rounded-none sm:rounded-l-(--radius-lg)",
        )}
        data-testid="chat-panel"
      >
        {open ? (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
              <h2 id={titleId} className="min-w-0 truncate text-lg font-bold">
                {title}
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t.close}
                className="-m-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-navy-50"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <ChatThread bookingId={bookingId} audience={audience} peer={peer} locale={locale} t={t} te={te} onRead={onRead} />
          </div>
        ) : null}
      </dialog>
    </>
  );
}
