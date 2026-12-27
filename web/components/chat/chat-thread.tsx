"use client";

import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Ban, Camera, Flag, RotateCw, SendHorizontal, X } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { ErrorCode } from "@/lib/errors";
import { fmt } from "@/lib/i18n/format";
import { sendChatMessageAction, sendChatPhotoAction } from "@/lib/actions/chat";
import { CHAT_COUNTER_FROM, CHAT_PHOTOS_PER_BOOKING, CHAT_POLL_MS, CHAT_POLL_SLOW_MS, CHAT_QUIET_MS, CHAT_TEXT_MAX } from "@/lib/bookings/chat-rules";
import { PICKER_MAX_BYTES } from "@/lib/files/limits";
import {
  groupByDay,
  markReported,
  mergeAnswer,
  mergeMessages,
  newMessages,
  pendingItem,
  photoView,
  setState,
  type ChatAnswer,
  type ChatBlockState,
  type ChatMessage,
  type ChatPeer,
  type ThreadItem,
} from "@/lib/chat/thread";
import { createVisiblePoller } from "@/lib/utils/visible-poller";
import { formatTimeIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { BlockedNote, BlockSheet } from "./block";
import { ReportSheet } from "./report-sheet";

/** The clock, outside render (only event handlers and the poll call it). */
const clock = () => Date.now();

/** The picker's own refusals (P9-T12) and the photo cap, next to the server's codes. */
const PHOTO_PROBLEMS = { photoType: "type", photoTooLarge: "tooLarge", photoFailed: "failed", photoLimit: "limit" } as const;
type Problem = ErrorCode | keyof typeof PHOTO_PROBLEMS;

/** The chat's own words for its refusals, else the shared ones (unknown → generic). */
function errorText(code: Problem, t: Messages["chat"], te: Messages["errors"]): string {
  if (code in PHOTO_PROBLEMS) return fmt(t.photoErrors[PHOTO_PROBLEMS[code as keyof typeof PHOTO_PROBLEMS]], { max: CHAT_PHOTOS_PER_BOOKING });
  if (code in t.errors) return t.errors[code as keyof Messages["chat"]["errors"]];
  return code in te ? te[code as keyof Messages["errors"]] : te.generic;
}

/** A photo picked and made small, waiting for Send. */
type Picked = { blob: Blob; url: string; width: number; height: number };

/** Something to read from the other side: the "New" line and the announcement skip removed messages, like the badge. */
const isNews = (m: ChatMessage) => m.from !== "me" && !m.removed;

/** What the polls have brought so far: up to which message, and up to which change of the chat. */
type Seen = { after: string | null; since: number | null };

async function fetchChat(bookingId: string, { after, since }: Seen): Promise<ChatAnswer | "gone" | null> {
  const query = new URLSearchParams({ ...(after === null ? {} : { after }), ...(since === null ? {} : { since: String(since) }) }).toString();
  const res = await fetch(`/api/bookings/${bookingId}/chat${query ? `?${query}` : ""}`, { cache: "no-store", headers: { accept: "application/json" } });
  if (res.status === 401 || res.status === 404) return "gone";
  if (!res.ok) return null;
  return (await res.json()) as ChatAnswer;
}

function sendPhoto(bookingId: string, clientId: string, text: string, photo: Blob) {
  const form = new FormData();
  form.set("bookingId", bookingId);
  form.set("clientId", clientId);
  form.set("text", text);
  form.set("photo", photo, "photo");
  return sendChatPhotoAction(form);
}

/**
 * The chat itself (P9-T11, 06 §19.2): the messages as bubbles under day lines, polled every 4 s
 * while on screen (15 s after a quiet minute), and the box to write in. Sending shows the bubble at
 * once; a failed one is tapped to retry with the same client id, so it is stored once. Photos
 * (P9-T12, 06 §19.4): picked, made small here, shown from the phone's copy, opened full size on the page.
 * Messages staff removed lose their words at the next poll; the other side's can be reported (P9-T13, 06 §19.5).
 * **Block** at the top closes the chat for both; the one who blocked undoes it here (P9-T14, 06 §19.6).
 */
export function ChatThread({
  bookingId,
  audience,
  peer,
  locale,
  t,
  te,
  onRead,
}: {
  bookingId: string;
  audience: "customer" | "technician";
  /** The other person, whom **Block** is about; null while the booking has no technician. */
  peer: ChatPeer | null;
  locale: Locale;
  t: Messages["chat"];
  te: Messages["errors"];
  /** The panel has read everything (the button's badge goes to 0). */
  onRead?: () => void;
}) {
  const [items, setItems] = useState<ThreadItem[]>([]);
  const [open, setOpen] = useState<boolean | null>(null);
  /** I blocked the other person. That they blocked me is never known here: the chat is just closed. */
  const [blocked, setBlocked] = useState(false);
  const [failedLoad, setFailedLoad] = useState(false);
  const [newFrom, setNewFrom] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<Problem | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ThreadItem | null>(null);
  const [blocking, setBlocking] = useState<ChatPeer | null>(null);
  /** Only polls move it. Sending must not: a message of the other side stored just before mine has a smaller id. */
  const seen = useRef<Seen>({ after: null, since: null });
  const listRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDialogElement>(null);
  const lastActivity = useRef(0);
  const loaded = useRef(false);
  /** Blocks and unblocks made here: a poll asked before the last one doesn't know of it yet. */
  const blockChanges = useRef(0);
  /** Photos of bubbles not yet stored, by client id (a retry sends the same one). */
  const outbox = useRef(new Map<string, Blob>());
  const urls = useRef(new Set<string>());

  useEffect(() => {
    lastActivity.current = clock();
    const poller = createVisiblePoller({
      doc: document,
      everyMs: () => (clock() - lastActivity.current > CHAT_QUIET_MS ? CHAT_POLL_SLOW_MS : CHAT_POLL_MS),
      run: async () => {
        const { after } = seen.current;
        const askedAt = blockChanges.current;
        const answer = await fetchChat(bookingId, seen.current).catch(() => null);
        if (answer === "gone") return poller.stop();
        if (!answer) return setFailedLoad(true);
        setFailedLoad(false);
        if (askedAt === blockChanges.current) {
          setOpen(answer.open);
          setBlocked(answer.blockedByMe === true);
        }
        const fresh = newMessages(answer.messages, after);
        seen.current = { after: fresh.at(-1)?.id ?? after, since: answer.rev };
        if (!loaded.current) {
          loaded.current = true;
          const { readUpTo } = answer;
          setNewFrom(readUpTo === null ? null : (fresh.find((m) => isNews(m) && m.id > readUpTo)?.id ?? null));
        } else {
          const latest = fresh.findLast(isNews);
          if (latest) {
            lastActivity.current = clock();
            setAnnounce(fmt(t.newMessage, { text: latest.text || t.photo }));
          }
        }
        if (answer.messages.length) setItems((prev) => mergeAnswer(prev, answer.messages, after));
        onRead?.();
      },
    });
    return poller.stop;
  }, [bookingId, t.newMessage, t.photo, onRead]);

  // Keep the newest message in view.
  useEffect(() => {
    const list = listRef.current!;
    list.scrollTop = list.scrollHeight;
  }, [items.length]);

  // The phone's copies of photos live until the panel closes.
  useEffect(() => {
    const made = urls.current;
    return () => {
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    const dialog = viewerRef.current!;
    if (viewing && !dialog.open) dialog.showModal();
    if (!viewing && dialog.open) dialog.close();
  }, [viewing]);

  // What was pressed is gone once a message is reported (its flag) or the person blocked (Block) or
  // unblocked (Unblock): keep the keyboard in the chat.
  useEffect(() => {
    if (!reporting && !blocking && document.activeElement === document.body) listRef.current!.focus({ preventScroll: true });
  }, [reporting, blocking, blocked]);

  function onReported(id: string) {
    setItems((prev) => markReported(prev, id));
    setAnnounce(t.report.done);
    setReporting(null);
  }

  function onBlockChange(person: ChatPeer, state: ChatBlockState) {
    blockChanges.current += 1;
    setOpen(state.open);
    setBlocked(state.blockedByMe);
    setAnnounce(fmt(state.blockedByMe ? t.block.done : t.block.undone, { name: person.name }));
    setBlocking(null);
  }

  async function deliver(clientId: string, body: string) {
    setItems((prev) => setState(prev, clientId, "sending"));
    setError(null);
    const photo = outbox.current.get(clientId);
    const result = await (photo ? sendPhoto(bookingId, clientId, body, photo) : sendChatMessageAction(bookingId, { text: body, clientId })).catch(() => null);
    if (result?.ok) {
      outbox.current.delete(clientId);
      lastActivity.current = clock();
      setItems((prev) => mergeMessages(prev, [result.message]));
      return;
    }
    setItems((prev) => setState(prev, clientId, "failed"));
    if (result) {
      setError(result.photos ? "photoLimit" : result.code);
      if (result.code === "CHAT_CLOSED") setOpen(false);
    }
  }

  function send() {
    const body = text.trim();
    if (!body && !picked) return;
    const clientId = crypto.randomUUID();
    if (picked) outbox.current.set(clientId, picked.blob);
    const local = picked ? { url: picked.url, width: picked.width, height: picked.height } : undefined;
    setItems((prev) => [...prev, pendingItem(clientId, body, { local })]);
    setText("");
    setPicked(null);
    void deliver(clientId, body);
  }

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) return setError("photoType");
    if (file.size > PICKER_MAX_BYTES) return setError("photoTooLarge");
    setPreparing(true);
    try {
      const { ImageTooLargeError, preparePhoto } = await import("@/lib/files/compress");
      const blob = await preparePhoto(file).catch((e: unknown) => (e instanceof ImageTooLargeError ? null : Promise.reject(e)));
      if (!blob) return setError("photoTooLarge");
      // Its size from the header, like the server reads it: the bubble keeps its space.
      const { imageDimensions } = await import("@/lib/files/dimensions");
      const size = imageDimensions(new Uint8Array(await blob.arrayBuffer()));
      if (!size) return setError("photoFailed");
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      setPicked({ blob, url, ...size });
    } catch {
      setError("photoFailed");
    } finally {
      setPreparing(false);
    }
  }

  function dropPicked(photo: Picked) {
    URL.revokeObjectURL(photo.url);
    urls.current.delete(photo.url);
    setPicked(null);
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
  const photoLocked = open === null || preparing || picked !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 pb-3">
        <p className="min-w-0 text-xs text-ink-muted">{t.note}</p>
        {/* Clear of the panel's × above it. Not shown before the first load has said whether I blocked them, but its place is kept. */}
        {peer && !blocked ? (
          <button
            type="button"
            onClick={() => setBlocking(peer)}
            disabled={open === null}
            aria-label={fmt(t.block.open, { name: peer.name })}
            aria-haspopup="dialog"
            className="mt-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[10px] border border-border px-3 text-sm font-semibold text-ink-muted hover:bg-navy-50 hover:text-ink disabled:invisible"
            data-testid="chat-block-open"
          >
            <Ban aria-hidden="true" className="size-4" />
            {t.block.button}
          </button>
        ) : null}
      </div>
      {/* Few messages sit at the bottom, next to the box, like any chat (no empty block under them). */}
      <div ref={listRef} role="group" aria-label={t.list} tabIndex={0} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3 focus-visible:-outline-offset-2" data-testid="chat-messages">
        <div className="mt-auto space-y-3">
        {open !== null && items.length === 0 ? (
          <p className="rounded-md bg-navy-50 p-3 text-sm text-ink-muted">{audience === "customer" ? t.empty : t.emptyTechnician}</p>
        ) : null}
        {groups.map((group) => (
          <div key={group.day} className="space-y-2">
            <p className="text-center text-xs font-semibold text-ink-muted">{group.label}</p>
            {group.items.map((item) => {
              const mine = item.from === "me";
              const shot = photoView(item);
              const removed = item.removed ? (item.removed === "hidden" ? t.removed : t.deleted) : null;
              const words = removed ?? item.text;
              return (
                <div key={item.clientId ?? item.id} className="space-y-2">
                  {item.id === newFrom ? (
                    <p className="flex items-center gap-2 text-xs font-semibold text-orange-700">
                      <span aria-hidden="true" className="h-px flex-1 bg-orange-500" />
                      {t.newLine}
                      <span aria-hidden="true" className="h-px flex-1 bg-orange-500" />
                    </p>
                  ) : null}
                  <div className={cn("flex items-center gap-1", mine ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[85%] min-w-0 rounded-(--radius-lg) text-sm",
                        shot ? "p-1.5" : "px-3 py-2",
                        mine ? "rounded-br-sm" : "rounded-bl-sm",
                        removed ? "border border-dashed border-border text-ink-muted" : mine ? "bg-navy-700 text-on-strong" : "bg-navy-50 text-ink",
                      )}
                      data-testid={mine ? "chat-mine" : "chat-theirs"}
                    >
                      <span className="sr-only">{mine ? t.you : item.from === "technician" ? t.technician : t.customer}: </span>
                      {shot ? (
                        <button
                          type="button"
                          onClick={() => setViewing(shot.src)}
                          aria-label={t.openPhoto}
                          aria-haspopup="dialog"
                          className="block max-w-full overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
                          data-testid="chat-photo"
                        >
                          {/* The phone's copy, or a private, session-checked file: not something next/image can fetch. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={shot.src} alt="" width={shot.width} height={shot.height} loading="lazy" decoding="async" className="block h-auto max-h-80 w-60 max-w-full bg-navy-100 object-cover" />
                        </button>
                      ) : null}
                      <div className={cn(shot && "px-1.5 pt-1")}>
                        {words ? <p className="whitespace-pre-wrap wrap-break-word">{words}</p> : null}
                        {item.state === "failed" ? (
                          <button
                            type="button"
                            onClick={() => void deliver(item.clientId!, item.text)}
                            className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold underline"
                          >
                            <RotateCw aria-hidden="true" className="size-3.5" />
                            {t.failed}
                          </button>
                        ) : (
                          <p className={cn("mt-0.5 text-right text-xs", mine && !removed ? "opacity-80" : "text-ink-muted")}>
                            {item.state === "sending" ? t.sending : formatTimeIST(item.sentAt, locale)}
                            {item.reported ? ` · ${t.reported}` : null}
                          </p>
                        )}
                      </div>
                    </div>
                    {mine || removed || item.reported ? null : (
                      <button
                        type="button"
                        onClick={() => setReporting(item)}
                        aria-label={t.report.title}
                        aria-haspopup="dialog"
                        className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-navy-50 hover:text-ink"
                        data-testid="chat-report-open"
                      >
                        <Flag aria-hidden="true" className="size-4" />
                      </button>
                    )}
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
        {blocked && peer ? (
          <BlockedNote bookingId={bookingId} peer={peer} onChange={(state) => onBlockChange(peer, state)} t={t} te={te} />
        ) : open === false ? (
          <p className="rounded-md bg-navy-50 p-3 text-center text-sm font-medium text-navy-700" data-testid="chat-closed">
            {closedLine}
          </p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            className="space-y-2"
          >
            {error && error !== "CHAT_CLOSED" ? (
              <p role="alert" className="text-xs font-medium text-red-600">
                {errorText(error, t, te)}
              </p>
            ) : null}
            {preparing ? (
              <p role="status" className="text-xs text-ink-muted">
                {t.preparingPhoto}
              </p>
            ) : null}
            {picked ? (
              <div className="flex items-start gap-2" data-testid="chat-picked">
                {/* eslint-disable-next-line @next/next/no-img-element -- the phone's own copy (an object URL) */}
                <img src={picked.url} alt={t.pickedPhoto} width={picked.width} height={picked.height} className="h-16 w-auto max-w-24 rounded-md border border-border object-cover" />
                <button
                  type="button"
                  onClick={() => dropPicked(picked)}
                  aria-label={t.removePhoto}
                  className="grid size-11 place-items-center rounded-full bg-navy-50 text-ink-muted hover:bg-navy-100"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
            ) : null}
            <div className="flex items-end gap-2">
              <label
                className={cn(
                  "grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-navy-700 hover:bg-navy-50 has-focus-visible:outline-2 has-focus-visible:outline-navy-700",
                  photoLocked && "pointer-events-none opacity-50",
                )}
              >
                <Camera aria-hidden="true" className="size-5" />
                <span className="sr-only">{t.addPhoto}</span>
                <input type="file" accept="image/*" disabled={photoLocked} onChange={(event) => void onPick(event)} className="sr-only" data-testid="chat-photo-input" />
              </label>
              <label className="min-w-0 flex-1">
                <span className="sr-only">{t.label}</span>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={onKeyDown}
                  rows={1}
                  maxLength={CHAT_TEXT_MAX}
                  placeholder={picked ? t.captionPlaceholder : t.placeholder}
                  disabled={open === null}
                  className="block max-h-32 min-h-11 w-full resize-none rounded-md border border-border bg-surface px-3 py-2.5 text-base field-sizing-content focus-visible:outline-2 focus-visible:outline-navy-700"
                />
              </label>
              <button
                type="submit"
                disabled={open === null || preparing || (text.trim() === "" && !picked)}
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

      {/* Full size on the page, not a new tab: an installed app on iPhone has no sign-in in the browser. */}
      <dialog
        ref={viewerRef}
        aria-label={t.photoFull}
        onClose={() => setViewing(null)}
        onClick={(event) => {
          if (event.target === viewerRef.current) setViewing(null);
        }}
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-navy-900/90"
        data-testid="chat-photo-viewer"
      >
        {viewing ? (
          <div className="flex flex-col items-end gap-2 p-3">
            <button
              type="button"
              onClick={() => setViewing(null)}
              aria-label={t.closePhoto}
              className="grid size-11 place-items-center rounded-full bg-surface text-ink shadow-md hover:bg-navy-50"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- see the thumbnail */}
            <img src={viewing} alt={t.photoFull} className="max-h-[calc(100dvh-5.5rem)] max-w-[calc(100vw-1.5rem)] rounded-md object-contain" />
          </div>
        ) : null}
      </dialog>

      <ReportSheet bookingId={bookingId} message={reporting} onClose={() => setReporting(null)} onReported={onReported} t={t} te={te} />
      <BlockSheet bookingId={bookingId} audience={audience} peer={blocking} onClose={() => setBlocking(null)} onChange={onBlockChange} t={t} te={te} />
    </div>
  );
}
