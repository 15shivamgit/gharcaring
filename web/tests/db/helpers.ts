import { eq, inArray, like, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import {
  addresses,
  adminAuditLog,
  bookingEvents,
  bookingLiveLocation,
  bookingOtps,
  bookingPhotos,
  bookings,
  estimates,
  files,
  mechanicDocuments,
  mechanicLocations,
  bookingOffers,
  mechanicSkills,
  mechanics,
  notifications,
  payments,
  profiles,
  pushSubscriptions,
  smsMessages,
  reviews,
  user,
  verification,
} from "@/lib/db/schema";
import type { MechanicStatus, UserRole } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";

/** Random valid Indian mobile in E.164 (+91 9XXXXXXXXX). */
export function randomPhone(): string {
  const rest = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join("");
  return `+919${rest}`;
}

/** Inserts a Better Auth user + profile directly (fast setup for data-layer tests). */
export async function createTestUser(role: UserRole | null = null): Promise<Actor & { phone: string }> {
  const db = requireDb();
  const id = uuidv7();
  const phone = randomPhone();
  await db.insert(user).values({
    id,
    name: phone,
    email: `${phone.slice(1)}@test.gharcare.invalid`,
    phoneNumber: phone,
    phoneNumberVerified: true,
  });
  await db.insert(profiles).values({ id, phone, role });
  return { userId: id, role, phone };
}

/** A user with role mechanic + their `mechanics` row (and optional skills by category id). */
export async function createTestMechanic(
  status: MechanicStatus = "approved",
  categoryIds: string[] = [],
): Promise<Actor & { phone: string }> {
  const u = await createTestUser("mechanic");
  const db = requireDb();
  await db.insert(mechanics).values({ id: u.userId, status, languages: ["hi"] });
  for (const categoryId of categoryIds) await db.insert(mechanicSkills).values({ mechanicId: u.userId, categoryId });
  return u;
}

/**
 * Removes test users and everything that points at them, children first
 * (notifications, SMS → bookings → audit rows → mechanics → addresses/files → profiles → user; every FK
 * is RESTRICT).
 */
export async function deleteTestUsers(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = requireDb();
  const owned = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(or(inArray(bookings.customerId, ids), inArray(bookings.mechanicId, ids), inArray(bookings.createdBy, ids)));
  const bookingIds = owned.map((b) => b.id);
  await db
    .delete(notifications)
    .where(bookingIds.length ? or(inArray(notifications.userId, ids), inArray(notifications.bookingId, bookingIds)) : inArray(notifications.userId, ids));
  await db
    .delete(smsMessages)
    .where(bookingIds.length ? or(inArray(smsMessages.userId, ids), inArray(smsMessages.bookingId, bookingIds)) : inArray(smsMessages.userId, ids));
  await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids));
  await db
    .delete(bookingOffers)
    .where(bookingIds.length ? or(inArray(bookingOffers.bookingId, bookingIds), inArray(bookingOffers.mechanicId, ids)) : inArray(bookingOffers.mechanicId, ids));
  if (bookingIds.length) {
    await db.delete(reviews).where(inArray(reviews.bookingId, bookingIds));
    await db.delete(bookingEvents).where(inArray(bookingEvents.bookingId, bookingIds));
    await db.delete(bookingLiveLocation).where(inArray(bookingLiveLocation.bookingId, bookingIds));
    await db.delete(bookingOtps).where(inArray(bookingOtps.bookingId, bookingIds));
    await db.delete(bookingPhotos).where(inArray(bookingPhotos.bookingId, bookingIds));
    await db.delete(estimates).where(inArray(estimates.bookingId, bookingIds));
    await db.delete(payments).where(inArray(payments.bookingId, bookingIds));
    await db.delete(bookings).where(inArray(bookings.id, bookingIds));
  }
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.adminId, ids));
  await db.delete(mechanicSkills).where(inArray(mechanicSkills.mechanicId, ids));
  await db.delete(mechanicLocations).where(inArray(mechanicLocations.mechanicId, ids));
  await db.delete(mechanicDocuments).where(inArray(mechanicDocuments.mechanicId, ids));
  await db.delete(mechanics).where(inArray(mechanics.id, ids));
  await db.update(profiles).set({ avatarFileId: null }).where(inArray(profiles.id, ids));
  await db.delete(files).where(inArray(files.ownerId, ids));
  await db.delete(addresses).where(inArray(addresses.userId, ids));
  await db.delete(profiles).where(inArray(profiles.id, ids));
  await db.delete(user).where(inArray(user.id, ids)); // cascades session + account
}

export async function deleteUserByPhone(phone: string): Promise<void> {
  const db = requireDb();
  const rows = await db.select({ id: user.id }).from(user).where(eq(user.phoneNumber, phone));
  await deleteTestUsers(rows.map((r) => r.id));
  await db.delete(verification).where(like(verification.identifier, `%${phone}`));
}
