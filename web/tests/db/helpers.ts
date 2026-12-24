import { eq, inArray, like, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import {
  addresses,
  customerPlans,
  serviceAreas,
  adminAuditLog,
  privacyRequests,
  bookingEvents,
  bookingLiveLocation,
  bookingRoutes,
  bookingOtps,
  bookingPhotos,
  bookings,
  coupons,
  referrals,
  broadcasts,
  complaints,
  messageTemplates,
  cmsBlocks,
  cmsBanners,
  cmsFaqs,
  cmsHeroSlides,
  cmsMenus,
  cmsCityServiceContent,
  cmsTestimonials,
  cmsBlockVersions,
  cmsPages,
  cmsPageVersions,
  cmsSettings,
  mediaAssets,
  estimates,
  scrapOffers,
  files,
  mechanicDocuments,
  mechanicLocations,
  bookingOffers,
  mechanicActions,
  mechanicSkills,
  mechanicWeeklyOff,
  mechanics,
  notifications,
  payments,
  invoices,
  refunds,
  webhookEvents,
  mechanicLedger,
  profiles,
  pushSubscriptions,
  smsMessages,
  reviews,
  staffMembers,
  user,
  verification,
} from "@/lib/db/schema";
import type { MechanicStatus, StaffRole, UserRole } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";
import { loadStaffAccess } from "@/lib/data/staff";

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
  // An admin is the owner unless a test asks for another staff role (createTestStaff, AC-T01).
  if (role === "admin") {
    await db.insert(staffMembers).values({ userId: id, staffRole: "super_admin", cities: [] });
    return { userId: id, role, phone, staff: await loadStaffAccess(id) };
  }
  return { userId: id, role, phone };
}

/** An admin with this staff role and city scope (empty = all), as getSession() would build them. */
export async function createTestStaff(staffRole: StaffRole, cities: string[] = [], { active = true } = {}): Promise<Actor & { phone: string }> {
  const u = await createTestUser(null);
  const db = requireDb();
  await db.update(profiles).set({ role: "admin" }).where(eq(profiles.id, u.userId));
  await db.insert(staffMembers).values({ userId: u.userId, staffRole, cities, isActive: active });
  return { ...u, role: "admin", staff: await loadStaffAccess(u.userId) };
}

/**
 * An active service area around `at` (P4-T05: a pinned address books only inside one). Tests that
 * book at their own far-off spot open one there and close it in afterAll.
 */
export async function openServiceArea(at: { lat: number; lng: number }, radiusKm = 5): Promise<string> {
  const id = uuidv7();
  await requireDb().insert(serviceAreas).values({ id, city: "Begusarai", centerLat: at.lat, centerLng: at.lng, radiusKm, isActive: true });
  return id;
}

export async function closeServiceArea(id: string | undefined): Promise<void> {
  if (id) await requireDb().delete(serviceAreas).where(eq(serviceAreas.id, id));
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
  // Referrals (P9-T02) by or of test users, or on their bookings.
  await db
    .delete(referrals)
    .where(
      bookingIds.length
        ? or(inArray(referrals.referrerId, ids), inArray(referrals.refereeId, ids), inArray(referrals.bookingId, bookingIds))
        : or(inArray(referrals.referrerId, ids), inArray(referrals.refereeId, ids)),
    );
  await db
    .delete(mechanicLedger)
    .where(
      bookingIds.length
        ? or(inArray(mechanicLedger.mechanicId, ids), inArray(mechanicLedger.createdBy, ids), inArray(mechanicLedger.bookingId, bookingIds))
        : or(inArray(mechanicLedger.mechanicId, ids), inArray(mechanicLedger.createdBy, ids)),
    );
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
  // Testimonials (AC-T12) test staff saved, or that quote a test booking's review.
  await db
    .delete(cmsTestimonials)
    .where(bookingIds.length ? or(inArray(cmsTestimonials.updatedBy, ids), inArray(cmsTestimonials.reviewId, bookingIds)) : inArray(cmsTestimonials.updatedBy, ids));
  await db.delete(cmsFaqs).where(inArray(cmsFaqs.updatedBy, ids));
  await db.delete(cmsBanners).where(inArray(cmsBanners.updatedBy, ids));
  // Before media_assets: a slide's images are a restrict foreign key.
  await db.delete(cmsHeroSlides).where(inArray(cmsHeroSlides.updatedBy, ids));
  await db.delete(cmsMenus).where(inArray(cmsMenus.updatedBy, ids));
  await db.delete(cmsCityServiceContent).where(inArray(cmsCityServiceContent.updatedBy, ids));
  // Complaints (P8-T03) on test bookings or raised by test users; their events cascade.
  await db
    .delete(complaints)
    .where(bookingIds.length ? or(inArray(complaints.bookingId, bookingIds), inArray(complaints.raisedBy, ids)) : inArray(complaints.raisedBy, ids));
  if (bookingIds.length) {
    await db.delete(reviews).where(inArray(reviews.bookingId, bookingIds));
    await db.delete(bookingEvents).where(inArray(bookingEvents.bookingId, bookingIds));
    await db.delete(bookingLiveLocation).where(inArray(bookingLiveLocation.bookingId, bookingIds));
    await db.delete(bookingRoutes).where(inArray(bookingRoutes.bookingId, bookingIds));
    await db.delete(bookingOtps).where(inArray(bookingOtps.bookingId, bookingIds));
    await db.delete(bookingPhotos).where(inArray(bookingPhotos.bookingId, bookingIds));
    await db.delete(estimates).where(inArray(estimates.bookingId, bookingIds));
    await db.delete(scrapOffers).where(inArray(scrapOffers.bookingId, bookingIds));
    await db.delete(webhookEvents).where(inArray(webhookEvents.bookingId, bookingIds));
    await db.delete(invoices).where(inArray(invoices.bookingId, bookingIds));
    await db.delete(refunds).where(inArray(refunds.bookingId, bookingIds));
    await db.delete(payments).where(inArray(payments.bookingId, bookingIds));
    // Warranty re-visits point at their original booking (AC-T06 tests), a cancelled booking at the one
    // that carried its fee (P7-T08): unlink before deleting both.
    await db.update(bookings).set({ parentBookingId: null, feeCarriedTo: null }).where(inArray(bookings.id, bookingIds));
    await db.delete(bookings).where(inArray(bookings.id, bookingIds));
  }
  // Coupons (P9-T01) test staff made or a test customer owns; their bookings are gone by now.
  await db.delete(coupons).where(or(inArray(coupons.createdBy, ids), inArray(coupons.ownerId, ids)));
  // Refunds staff started on other people's bookings (P7-T08).
  await db.delete(refunds).where(inArray(refunds.createdBy, ids));
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.adminId, ids));
  // Privacy requests (AC-T16): about them, or logged / handled by them.
  await db
    .delete(privacyRequests)
    .where(or(inArray(privacyRequests.userId, ids), inArray(privacyRequests.createdBy, ids), inArray(privacyRequests.handledBy, ids)));
  // Communication (AC-T08): staff-made broadcasts and template versions.
  await db.delete(broadcasts).where(or(inArray(broadcasts.createdBy, ids), inArray(broadcasts.cancelledBy, ids)));
  await db.delete(messageTemplates).where(inArray(messageTemplates.updatedBy, ids));
  // CMS (AC-T09): blocks and pages test staff saved, with their versions; settings; site images.
  const blockIds = (await db.select({ id: cmsBlocks.id }).from(cmsBlocks).where(inArray(cmsBlocks.updatedBy, ids))).map((b) => b.id);
  await db.delete(cmsBlockVersions).where(blockIds.length ? or(inArray(cmsBlockVersions.publishedBy, ids), inArray(cmsBlockVersions.blockId, blockIds)) : inArray(cmsBlockVersions.publishedBy, ids));
  if (blockIds.length) await db.delete(cmsBlocks).where(inArray(cmsBlocks.id, blockIds));
  await db.update(cmsPages).set({ publishAt: null, scheduledBy: null, scheduledNote: null }).where(inArray(cmsPages.scheduledBy, ids));
  await db.update(cmsPageVersions).set({ reviewedByName: null, reviewedOn: null, reviewedMarkedBy: null }).where(inArray(cmsPageVersions.reviewedMarkedBy, ids));
  const pageIds = (await db.select({ id: cmsPages.id }).from(cmsPages).where(inArray(cmsPages.updatedBy, ids))).map((p) => p.id);
  await db.delete(cmsPageVersions).where(pageIds.length ? or(inArray(cmsPageVersions.publishedBy, ids), inArray(cmsPageVersions.pageId, pageIds)) : inArray(cmsPageVersions.publishedBy, ids));
  if (pageIds.length) await db.delete(cmsPages).where(inArray(cmsPages.id, pageIds));
  await db.delete(cmsSettings).where(inArray(cmsSettings.updatedBy, ids));
  await db.delete(mediaAssets).where(inArray(mediaAssets.uploadedBy, ids));
  await db.update(staffMembers).set({ invitedBy: null }).where(inArray(staffMembers.invitedBy, ids));
  await db.delete(staffMembers).where(inArray(staffMembers.userId, ids));
  await db.delete(mechanicActions).where(or(inArray(mechanicActions.mechanicId, ids), inArray(mechanicActions.createdBy, ids)));
  await db.delete(mechanicSkills).where(inArray(mechanicSkills.mechanicId, ids));
  await db.delete(mechanicWeeklyOff).where(inArray(mechanicWeeklyOff.mechanicId, ids));
  await db.delete(mechanicLocations).where(inArray(mechanicLocations.mechanicId, ids));
  await db.delete(mechanicDocuments).where(inArray(mechanicDocuments.mechanicId, ids));
  await db.delete(mechanics).where(inArray(mechanics.id, ids));
  await db.update(profiles).set({ avatarFileId: null }).where(inArray(profiles.id, ids));
  await db.delete(files).where(inArray(files.ownerId, ids));
  // AMC plans bought (P9-T08): before addresses (restrict).
  await db.delete(customerPlans).where(inArray(customerPlans.customerId, ids));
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
