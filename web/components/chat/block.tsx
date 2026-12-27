"use client";

import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { setChatBlockAction } from "@/lib/actions/chat";
import type { ChatBlockState, ChatPeer } from "@/lib/chat/thread";
import { useRunner } from "@/components/admin/kit/use-runner";
import { FormMessage } from "@/components/auth/form-message";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

/*
 * "Block" in the chat (P9-T14, 06 §19.6): the sheet that says what happens, and what stands where
 * the box was once the reader has blocked the other person.
 */

type Shared = {
  bookingId: string;
  /** The chat as the server left it. */
  onChange: (state: ChatBlockState) => void;
  t: Messages["chat"];
  te: Messages["errors"];
};

/** Blocks or unblocks this person, one call at a time. */
function useBlock({ bookingId, onChange, t, te }: Shared, peer: ChatPeer) {
  // Refused when the technician on the booking is another one now: nobody the reader means to block.
  const { pending, error, run } = useRunner({ ...te, NOT_FOUND: t.block.changed });
  return { pending, error, set: (blocked: boolean) => run(() => setChatBlockAction(bookingId, { blocked, assignedAt: peer.assignedAt }), onChange) };
}

type SheetProps = Omit<Shared, "onChange"> & {
  audience: "customer" | "technician";
  /** Whom it is about, as when it was opened; null = closed. */
  peer: ChatPeer | null;
  onClose: () => void;
  onChange: (peer: ChatPeer, state: ChatBlockState) => void;
};

/** "Block Raju?": what it does to the chat, to later bookings and to this one, and who gets to know. */
export function BlockSheet({ peer, ...rest }: SheetProps) {
  const { t, onClose } = rest;
  return (
    <Sheet open={peer !== null} onClose={onClose} title={fmt(t.block.title, { name: peer?.name ?? "" })} closeLabel={t.block.close}>
      {peer ? <BlockForm peer={peer} {...rest} /> : null}
    </Sheet>
  );
}

function BlockForm({ peer, audience, onClose, onChange, ...rest }: SheetProps & { peer: ChatPeer }) {
  const { t } = rest;
  const { pending, error, set } = useBlock({ ...rest, onChange: (state) => onChange(peer, state) }, peer);
  const customer = audience === "customer";
  const points = [t.block.closes, customer ? t.block.matchCustomer : t.block.matchTechnician, customer ? t.block.staysCustomer : t.block.staysTechnician, t.block.undo, t.block.private];
  return (
    <div className="space-y-4" data-testid="chat-block">
      <ul className="list-disc space-y-2 pl-5 text-sm marker:text-ink-muted">
        {points.map((point) => (
          <li key={point}>{fmt(point, { name: peer.name })}</li>
        ))}
      </ul>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button variant="danger" block onClick={() => set(true)} disabled={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.block.pending : t.block.submit}
        </Button>
        <Button variant="outline" block onClick={onClose} disabled={pending}>
          {t.block.cancel}
        </Button>
      </div>
    </div>
  );
}

/** Instead of the box: "You blocked Raju…" and the way back. */
export function BlockedNote({ peer, ...shared }: Shared & { peer: ChatPeer }) {
  const { t } = shared;
  const { pending, error, set } = useBlock(shared, peer);
  return (
    <div className="space-y-3 rounded-md bg-navy-50 p-3" data-testid="chat-blocked">
      <p className="text-center text-sm font-medium text-balance text-navy-700">{fmt(t.block.done, { name: peer.name })}</p>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button variant="outline" size="sm" block onClick={() => set(false)} disabled={pending} aria-label={pending ? undefined : fmt(t.block.unblockName, { name: peer.name })}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.block.unblocking : t.block.unblock}
      </Button>
    </div>
  );
}
