import { createHmac } from "node:crypto";
import type { AddressSnapshot } from "@/lib/db/schema/bookings";

/*
 * Pure rules of account deletion (P8-T02, guides/05 §5.1): when a deleted account is erased, what
 * its phone becomes, and what is left of an address on a kept booking.
 */

/** A deleted account is erased (anonymised) this many days after it was deleted. */
export const ERASE_AFTER_DAYS = 30;
export const ERASE_AFTER_MS = ERASE_AFTER_DAYS * 24 * 60 * 60_000;

/** The name an erased account shows everywhere (staff screens, partners' job history). */
export const DELETED_NAME = "Deleted user";

/** When the account deleted at `deletedAt` will be erased. */
export function eraseOn(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + ERASE_AFTER_MS);
}

/**
 * The phone column after erasure: HMAC-SHA256 with the server secret, 64 hex. Unique like the
 * number, and the same number gives the same value (fraud checks), but it can't be read back —
 * a plain hash of a 10-digit number could be reversed by trying them all.
 */
export function phoneHash(phone: string, secret: string): string {
  if (!secret) throw new Error("A secret is required to hash a phone number");
  return createHmac("sha256", secret).update(phone).digest("hex");
}

/** A kept booking's address after erasure: only the city and PIN stay (reports by area). */
export function scrubSnapshot(snapshot: AddressSnapshot): AddressSnapshot {
  return { label: "", line1: "", area: "", landmark: null, city: snapshot.city, pincode: snapshot.pincode };
}

/** Placeholder email for Better Auth's required, unique `user.email`. */
export function deletedEmail(userId: string): string {
  return `deleted-${userId}@deleted.invalid`;
}
