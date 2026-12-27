import "server-only";
import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { afterCommit, withTxRetry } from "@/lib/db/retry";
import {
  account,
  addresses,
  bookings,
  chatBlocks,
  complaints,
  customerNotes,
  files,
  leads,
  marketingSubscribers,
  mechanicDocuments,
  mechanicLocations,
  mechanics,
  notifications,
  profiles,
  pushSubscriptions,
  reviews,
  session,
  user,
} from "@/lib/db/schema";
import { findDeletionBlock } from "@/lib/data/account-deletion";
import { removeStoredDir, removeStoredFile } from "@/lib/files/storage";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { DELETED_NAME, ERASE_AFTER_MS, deletedEmail, eraseOn, phoneHash, scrubSnapshot } from "@/lib/privacy/erasure";
import { eraseChatMessages } from "./chat-cleanup";

/*
 * Account deletion (P8-T02, FR-A-05, guides/05 §5.1). `deleteOwnAccount` soft-deletes and signs
 * the user out everywhere; signing in again within 30 days lets them `restoreOwnAccount`; after
 * that the daily cron `anonymiseDeletedUsers` erases what identifies them and keeps the bookings,
 * payments and invoices (8 years, tax law) without a name.
 */

/** Accounts erased per cron run at most (Hostinger's 120 s limit; the rest wait a day). */
const ANONYMISE_MAX = 50;

function selfRole(actor: Actor): "customer" | "mechanic" {
  if (actor.role !== "customer" && actor.role !== "mechanic") throw new AppError("NOT_ALLOWED");
  return actor.role;
}

/**
 * The signed-in customer or partner deletes their account. Blocked by an unfinished booking or
 * (partners) a ledger balance that isn't 0. Already deleted → the same answer again.
 */
export async function deleteOwnAccount(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<{ eraseOn: Date }> {
  const role = selfRole(actor);
  return withTxRetry(() => requireDb().transaction((tx) => softDeleteAccount(tx, actor.userId, role, now)));
}

/**
 * The soft delete itself, in the caller's transaction: the app's own delete above, and staff
 * completing a DPDP deletion request (AC-T16, lib/services/privacy-requests.ts). Same blocks, same
 * effects; erased by the daily cron 30 days after `now`.
 */
export async function softDeleteAccount(tx: Tx, id: string, role: "customer" | "mechanic", now: Date): Promise<{ eraseOn: Date }> {
  // Locked first, so the checks below can't race a second delete or a restore.
  const [profile] = await tx.select({ deletedAt: profiles.deletedAt, phone: profiles.phone }).from(profiles).where(eq(profiles.id, id)).for("update");
  if (!profile) throw new AppError("NOT_FOUND");
  if (profile.deletedAt) return { eraseOn: eraseOn(profile.deletedAt) };

  const block = await findDeletionBlock(tx, id, role);
  if (block) throw new AppError(block.reason);

  // Deleting withdraws message consent at once (DPDP, guides/05 §5.2), not only after 30 days.
  await tx.update(profiles).set({ deletedAt: now, whatsappOptInAt: null }).where(eq(profiles.id, id));
  if (role === "mechanic") {
    await tx.update(mechanics).set({ isOnline: false, onlineSince: null }).where(eq(mechanics.id, id));
    await tx.delete(mechanicLocations).where(eq(mechanicLocations.mechanicId, id));
  }
  await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, id));
  // The phone's row too: it may come from a website form sent before signing in.
  await tx
    .update(marketingSubscribers)
    .set({ unsubscribedAt: now, unsubscribedBy: id })
    .where(
      and(or(eq(marketingSubscribers.userId, id), eq(marketingSubscribers.phone, profile.phone)), isNull(marketingSubscribers.unsubscribedAt)),
    );
  // Signed out on every phone.
  await tx.delete(session).where(eq(session.userId, id));
  return { eraseOn: eraseOn(now) };
}

/** A deleted account signed in again within 30 days and keeps it. */
export async function restoreOwnAccount(actor: Actor): Promise<void> {
  selfRole(actor);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [profile] = await tx
        .select({ deletedAt: profiles.deletedAt, anonymisedAt: profiles.anonymisedAt })
        .from(profiles)
        .where(eq(profiles.id, actor.userId))
        .for("update");
      if (!profile) throw new AppError("NOT_FOUND");
      // An erased account has no phone to sign in with; refuse anyway.
      if (profile.anonymisedAt) throw new AppError("NOT_ALLOWED");
      if (profile.deletedAt) await tx.update(profiles).set({ deletedAt: null }).where(eq(profiles.id, actor.userId));
    }),
  );
}

/**
 * Daily cron (`/api/cron/anonymise-deleted-users`): erases accounts deleted more than 30 days ago,
 * one transaction each (guides/05 §5.1 table). An account that has an unfinished booking or open
 * balance again (staff booked for them meanwhile) waits for the next run. Files go after commit.
 */
export async function anonymiseDeletedUsers({
  now = new Date(),
  secret = process.env.BETTER_AUTH_SECRET ?? "",
}: { now?: Date; secret?: string } = {}): Promise<{ anonymised: number }> {
  const db = requireDb();
  const cutoff = new Date(now.getTime() - ERASE_AFTER_MS);
  const due = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(lte(profiles.deletedAt, cutoff), isNull(profiles.anonymisedAt)))
    .orderBy(asc(profiles.deletedAt))
    .limit(ANONYMISE_MAX);

  let anonymised = 0;
  for (const { id } of due) {
    if (await anonymiseOne(id, cutoff, now, secret)) anonymised++;
  }
  return { anonymised };
}

async function anonymiseOne(id: string, cutoff: Date, now: Date, secret: string): Promise<boolean> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [p] = await tx
        .select({ role: profiles.role, phone: profiles.phone, deletedAt: profiles.deletedAt, anonymisedAt: profiles.anonymisedAt })
        .from(profiles)
        .where(eq(profiles.id, id))
        .for("update");
      // Restored or erased since the list was read.
      if (!p?.deletedAt || p.deletedAt > cutoff || p.anonymisedAt) return false;
      if (p.role === "customer" || p.role === "mechanic") {
        if (await findDeletionBlock(tx, id, p.role)) return false;
      }

      // Better Auth: no phone, no sessions, no provider link — the number can sign up afresh.
      await tx.update(user).set({ name: DELETED_NAME, phoneNumber: null, phoneNumberVerified: false, email: deletedEmail(id), image: null }).where(eq(user.id, id));
      await tx.delete(session).where(eq(session.userId, id));
      await tx.delete(account).where(eq(account.userId, id));

      await tx
        .update(profiles)
        .set({
          fullName: DELETED_NAME,
          phone: phoneHash(p.phone, secret),
          avatarFileId: null,
          tags: null,
          blockedReason: null,
          verbalConsentAt: null,
          verbalConsentBy: null,
          whatsappOptInAt: null,
          referralCode: null, // P9-T02: a deleted account refers no one
          anonymisedAt: now,
        })
        .where(eq(profiles.id, id));

      // Addresses stay (bookings point at them) with only the city and PIN.
      await tx
        .update(addresses)
        .set({ label: "", line1: "", area: "", landmark: null, lat: null, lng: null, isDefault: false, deletedAt: sql`COALESCE(${addresses.deletedAt}, ${now})` })
        .where(eq(addresses.userId, id));

      const own = await tx.select({ id: bookings.id, snapshot: bookings.addressSnapshot }).from(bookings).where(eq(bookings.customerId, id));
      for (const b of own) {
        await tx.update(bookings).set({ addressSnapshot: scrubSnapshot(b.snapshot), issueNote: null, lat: null, lng: null }).where(eq(bookings.id, b.id));
      }
      await tx.update(reviews).set({ comment: null }).where(eq(reviews.customerId, id));
      // Complaints stay for the technician's record and the counts; what the customer wrote goes (06 §15).
      await tx.update(complaints).set({ description: "", photoFileIds: [] }).where(eq(complaints.raisedBy, id));
      // What they wrote in booking chats, and the other side's notifications that quote it (P9-T13, 06 §19.5).
      await eraseChatMessages(tx, id, now);
      // Whom they blocked there, and who blocked them (P9-T14, 06 §19.6).
      await tx.delete(chatBlocks).where(or(eq(chatBlocks.customerId, id), eq(chatBlocks.mechanicId, id)));

      await tx.delete(notifications).where(eq(notifications.userId, id));
      await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, id));
      await tx.delete(customerNotes).where(eq(customerNotes.customerId, id));
      await tx.delete(marketingSubscribers).where(or(eq(marketingSubscribers.userId, id), eq(marketingSubscribers.phone, p.phone)));
      await tx.delete(leads).where(eq(leads.phone, p.phone));

      if (p.role === "mechanic") {
        await tx.update(mechanics).set({ bio: null, upiId: null, bankAccountName: null, bankAccountNumberLast4: null, bankIfsc: null, isOnline: false, onlineSince: null }).where(eq(mechanics.id, id));
        await tx.delete(mechanicLocations).where(eq(mechanicLocations.mechanicId, id));
        await tx.delete(mechanicDocuments).where(eq(mechanicDocuments.mechanicId, id));
      }

      // The photo, documents, complaint and chat photos; booking photos belong to their bookings (deleted after 90 days).
      const gone = await tx
        .select({ id: files.id, path: files.path })
        .from(files)
        .where(and(eq(files.ownerId, id), inArray(files.kind, ["avatar", "mechanic_doc", "complaint_photo", "chat_photo"])));
      if (gone.length > 0) await tx.delete(files).where(inArray(files.id, gone.map((f) => f.id)));

      afterCommit(async () => {
        for (const f of gone) await removeStoredFile(f.path);
        // Cached invoice PDFs carry the old name and address; a new one is made on request.
        for (const b of own) await removeStoredDir(`invoices/${b.id}`);
      });
      return true;
    }),
  );
}
