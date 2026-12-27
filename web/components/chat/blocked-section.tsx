import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatDateIST } from "@/lib/utils/dates";
import { BlockedPeople } from "./blocked-people";

/**
 * The profile's "Blocked in chat" (P9-T14, 06 §19.6) from `listOwnChatBlocks`: the names ("Technician"
 * or "Customer" for someone without one), since when, and the booking it was made in. Only the texts
 * it shows go to the browser: most people have blocked nobody.
 */
export function BlockedSection({
  blocks,
  audience,
  locale,
  t,
}: {
  blocks: readonly { id: string; name: string | null; bookingCode: string | null; at: Date }[];
  audience: "customer" | "technician";
  locale: Locale;
  t: Messages;
}) {
  const { block, blockedList: list, technician, customer } = t.chat;
  const { generic, network, UNAUTHENTICATED } = t.errors;
  const [intro, nameless] = audience === "customer" ? [list.introCustomer, technician] : [list.introTechnician, customer];
  return (
    <BlockedPeople
      people={blocks.map(({ id, name, bookingCode, at }) => {
        const date = formatDateIST(at, locale);
        return { id, name: name ?? nameless, since: bookingCode ? fmt(list.sinceIn, { date, code: bookingCode }) : fmt(list.since, { date }) };
      })}
      t={{ title: list.title, intro, unblock: block.unblock, unblockName: block.unblockName, unblocking: block.unblocking, undone: block.undone }}
      te={{ generic, network, UNAUTHENTICATED }}
    />
  );
}
