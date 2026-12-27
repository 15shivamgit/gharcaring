import "server-only";
import { requireDb } from "@/lib/db/client";
import type { Actor } from "@/lib/auth/actor";
import { loadUserData } from "@/lib/data/user-data";
import { CHAT_TYPES } from "@/lib/notifications/catalog";
import { writeAudit } from "@/lib/services/audit";
import { todayIST } from "@/lib/utils/dates";

/*
 * A person's data as JSON, for a DPDP access request (P8-T02, guides/05 §5.1). Staff with
 * `privacy.requests` only (checked by loadUserData); every export writes a `privacy.export` audit
 * row. What the person gave us and what we did for them — not internal records (staff notes, the
 * audit log, raw payment provider payloads). The queries are covered by test:db (520).
 */

export const USER_EXPORT_VERSION = 1;

export type UserDataExport = { filename: string; json: string };

export async function exportUserData(actor: Actor, userId: string, { now = new Date() }: { now?: Date } = {}): Promise<UserDataExport> {
  const r = await loadUserData(actor, userId);
  const forBooking = <T extends { bookingId: string }>(rows: T[], id: string) => rows.filter((x) => x.bookingId === id).map(({ bookingId: _, ...x }) => x);
  const codeOf = (bookingId: string | null) => r.bookings.find((b) => b.id === bookingId)?.code ?? null;
  const data = {
    exportVersion: USER_EXPORT_VERSION,
    exportedAt: now.toISOString(),
    account: { ...r.profile, phone: r.phone },
    addresses: r.addresses,
    bookings: r.bookings.map(({ id, customerId, ...b }) =>
      customerId === userId
        ? { ...b, as: "customer", payments: forBooking(r.payments, id), refunds: forBooking(r.refunds, id), invoices: forBooking(r.invoices, id) }
        : // A technician's jobs are other people's homes (P8-T05): the area, never the customer's
          // address, own words or refunds.
          {
            ...b,
            address: { city: b.address.city, pincode: b.address.pincode },
            issueNote: null,
            cancelReason: null,
            as: "technician",
            payments: forBooking(r.payments, id),
            refunds: [],
            invoices: forBooking(r.invoices, id),
          },
    ),
    reviewsGiven: r.reviewsGiven.map(({ bookingId, ...x }) => ({ booking: codeOf(bookingId), ...x })),
    // P8-T03: the photos as a count (the files are images, not data rows).
    complaintsRaised: r.complaintsRaised.map(({ bookingId, photoFileIds, ...x }) => ({ booking: codeOf(bookingId), ...x, photos: photoFileIds.length })),
    // P9-T13: what they wrote in booking chats, also what staff hid from the chat.
    chatMessages: r.chatMessages.map(({ bookingId, photoFileId, hiddenAt, ...x }) => ({ booking: codeOf(bookingId), ...x, photo: photoFileId !== null, removedByGharCare: hiddenAt !== null })),
    // P9-T14: the blocks they made there, by the booking.
    chatBlocks: r.chatBlocks.map(({ bookingId, ...x }) => ({ booking: codeOf(bookingId), ...x })),
    // A chat notification quotes the other side's message: that it came, not its words.
    notifications: r.notifications.map((n) => ((CHAT_TYPES as readonly string[]).includes(n.type) ? { ...n, params: {} } : n)),
    marketingOptIns: r.optIns,
    enquiries: r.enquiries,
    partner: r.partner,
  };
  await writeAudit(requireDb(), actor, { action: "privacy.export", targetTable: "profiles", targetId: userId });
  return { filename: `gharcare-data-${userId}-${todayIST(now)}.json`, json: JSON.stringify(data, null, 2) };
}
