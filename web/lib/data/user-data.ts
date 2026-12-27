import "server-only";
import { asc, eq, inArray, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import {
  addresses,
  bookingMessages,
  bookings,
  chatBlocks,
  complaints,
  invoices,
  leads,
  marketingSubscribers,
  mechanicDocuments,
  mechanicLedger,
  mechanicSkills,
  mechanics,
  notifications,
  payments,
  profiles,
  refunds,
  reviews,
  serviceCategories,
} from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";
import { madeBy } from "./chat-blocks";

/*
 * The rows of a person's data export (P8-T02, guides/05 §5.1): staff with `privacy.requests` only.
 * lib/export/user-data.ts shapes them into the JSON file and writes the audit row.
 */

export async function loadUserData(actor: Actor, userId: string) {
  if (!hasPermission(actor, "privacy.requests")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [profile] = await db
    .select({
      id: profiles.id,
      role: profiles.role,
      fullName: profiles.fullName,
      phone: profiles.phone,
      preferredLocale: profiles.preferredLocale,
      consentVersion: profiles.consentVersion,
      consentAt: profiles.consentAt,
      verbalConsentAt: profiles.verbalConsentAt,
      whatsappOptInAt: profiles.whatsappOptInAt,
      isBlocked: profiles.isBlocked,
      createdAt: profiles.createdAt,
      deletedAt: profiles.deletedAt,
      anonymisedAt: profiles.anonymisedAt,
    })
    .from(profiles)
    .where(eq(profiles.id, userId));
  if (!profile || profile.role === "admin") throw new AppError("NOT_FOUND");
  // An erased account's phone is a hash: nothing to match leads or opt-ins by.
  const phone = profile.anonymisedAt ? null : profile.phone;

  const ownAddresses = await db
    .select({
      label: addresses.label,
      line1: addresses.line1,
      area: addresses.area,
      landmark: addresses.landmark,
      city: addresses.city,
      pincode: addresses.pincode,
      lat: addresses.lat,
      lng: addresses.lng,
      isDefault: addresses.isDefault,
      createdAt: addresses.createdAt,
      deletedAt: addresses.deletedAt,
    })
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(asc(addresses.createdAt));

  const ownBookings = await db
    .select({
      id: bookings.id,
      code: bookings.code,
      customerId: bookings.customerId,
      service: serviceCategories.slug,
      status: bookings.status,
      address: bookings.addressSnapshot,
      scheduledDate: bookings.scheduledDate,
      timeSlot: bookings.timeSlot,
      issueTags: bookings.issueTags,
      issueNote: bookings.issueNote,
      inspectionFeePaise: bookings.inspectionFeePaise,
      approvedEstimatePaise: bookings.approvedEstimatePaise,
      totalDuePaise: bookings.totalDuePaise,
      paymentStatus: bookings.paymentStatus,
      cancelReason: bookings.cancelReason,
      createdAt: bookings.createdAt,
      completedAt: bookings.completedAt,
      cancelledAt: bookings.cancelledAt,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(or(eq(bookings.customerId, userId), eq(bookings.mechanicId, userId)))
    .orderBy(asc(bookings.createdAt));
  const bookingIds = ownBookings.map((b) => b.id);

  const [bookingPayments, bookingRefunds, bookingInvoices] = bookingIds.length
    ? await Promise.all([
        db
          .select({ bookingId: payments.bookingId, amountPaise: payments.amountPaise, method: payments.method, status: payments.status, refundedPaise: payments.refundedPaise, capturedAt: payments.capturedAt })
          .from(payments)
          .where(inArray(payments.bookingId, bookingIds)),
        db
          .select({ bookingId: refunds.bookingId, amountPaise: refunds.amountPaise, status: refunds.status, reason: refunds.reason, processedAt: refunds.processedAt })
          .from(refunds)
          .where(inArray(refunds.bookingId, bookingIds)),
        db.select({ bookingId: invoices.bookingId, number: invoices.number, amountPaise: invoices.amountPaise, issuedAt: invoices.issuedAt }).from(invoices).where(inArray(invoices.bookingId, bookingIds)),
      ])
    : [[], [], []];

  const reviewsGiven = await db
    .select({ bookingId: reviews.bookingId, rating: reviews.rating, tags: reviews.tags, comment: reviews.comment, createdAt: reviews.createdAt })
    .from(reviews)
    .where(eq(reviews.customerId, userId));
  const complaintsRaised = await db
    .select({
      bookingId: complaints.bookingId,
      category: complaints.category,
      description: complaints.description,
      photoFileIds: complaints.photoFileIds,
      status: complaints.status,
      resolutionNote: complaints.resolutionNote,
      createdAt: complaints.createdAt,
      resolvedAt: complaints.resolvedAt,
    })
    .from(complaints)
    .where(eq(complaints.raisedBy, userId))
    .orderBy(asc(complaints.createdAt));
  // Their own messages only (P9-T13, 06 §19.5): the other side's are that person's data.
  const chatMessages = await db
    .select({
      bookingId: bookingMessages.bookingId,
      sentAt: bookingMessages.createdAt,
      text: bookingMessages.body,
      photoFileId: bookingMessages.photoFileId,
      hiddenAt: bookingMessages.hiddenAt,
    })
    .from(bookingMessages)
    .where(eq(bookingMessages.senderId, userId))
    .orderBy(asc(bookingMessages.id));
  // Whom they blocked in the chat (P9-T14, 06 §19.6); that someone blocked them is that person's data.
  const blocksMade = await db.select({ bookingId: chatBlocks.bookingId, blockedAt: chatBlocks.createdAt }).from(chatBlocks).where(madeBy(userId)).orderBy(asc(chatBlocks.createdAt));
  const ownNotifications = await db
    .select({ type: notifications.type, params: notifications.params, readAt: notifications.readAt, createdAt: notifications.createdAt })
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(asc(notifications.createdAt));
  const optIns = await db
    .select({ channels: marketingSubscribers.channels, email: marketingSubscribers.email, source: marketingSubscribers.source, consentAt: marketingSubscribers.consentAt, unsubscribedAt: marketingSubscribers.unsubscribedAt })
    .from(marketingSubscribers)
    .where(phone ? or(eq(marketingSubscribers.userId, userId), eq(marketingSubscribers.phone, phone)) : eq(marketingSubscribers.userId, userId));
  const enquiries = phone
    ? await db
        .select({ type: leads.type, name: leads.name, email: leads.email, city: leads.city, message: leads.message, source: leads.source, status: leads.status, createdAt: leads.createdAt })
        .from(leads)
        .where(eq(leads.phone, phone))
    : [];

  const partner = profile.role === "mechanic" ? await partnerPart(userId) : null;

  return {
    profile,
    phone,
    addresses: ownAddresses,
    bookings: ownBookings,
    payments: bookingPayments,
    refunds: bookingRefunds,
    invoices: bookingInvoices,
    reviewsGiven,
    complaintsRaised,
    chatMessages,
    chatBlocks: blocksMade,
    notifications: ownNotifications,
    optIns,
    enquiries,
    partner,
  };
}

export type UserDataRows = Awaited<ReturnType<typeof loadUserData>>;

async function partnerPart(userId: string) {
  const db = requireDb();
  const [row] = await db
    .select({
      status: mechanics.status,
      employmentType: mechanics.employmentType,
      experienceYears: mechanics.experienceYears,
      bio: mechanics.bio,
      baseCity: mechanics.baseCity,
      serviceRadiusKm: mechanics.serviceRadiusKm,
      languages: mechanics.languages,
      idKind: mechanics.idKind,
      upiId: mechanics.upiId,
      bankAccountName: mechanics.bankAccountName,
      bankAccountNumberLast4: mechanics.bankAccountNumberLast4,
      bankIfsc: mechanics.bankIfsc,
      ratingAvg: mechanics.ratingAvg,
      ratingCount: mechanics.ratingCount,
      jobsCompleted: mechanics.jobsCompleted,
      agreementVersion: mechanics.agreementVersion,
      agreementAcceptedAt: mechanics.agreementAcceptedAt,
      submittedAt: mechanics.submittedAt,
      reviewedAt: mechanics.reviewedAt,
      createdAt: mechanics.createdAt,
    })
    .from(mechanics)
    .where(eq(mechanics.id, userId));
  if (!row) return null;
  const [skills, documents, ledger] = await Promise.all([
    db
      .select({ service: serviceCategories.slug })
      .from(mechanicSkills)
      .innerJoin(serviceCategories, eq(serviceCategories.id, mechanicSkills.categoryId))
      .where(eq(mechanicSkills.mechanicId, userId)),
    db
      .select({ type: mechanicDocuments.docType, status: mechanicDocuments.status, createdAt: mechanicDocuments.createdAt })
      .from(mechanicDocuments)
      .where(eq(mechanicDocuments.mechanicId, userId)),
    db
      .select({ type: mechanicLedger.entryType, amountPaise: mechanicLedger.amountPaise, note: mechanicLedger.note, reference: mechanicLedger.reference, createdAt: mechanicLedger.createdAt })
      .from(mechanicLedger)
      .where(eq(mechanicLedger.mechanicId, userId))
      .orderBy(asc(mechanicLedger.createdAt)),
  ]);
  return { ...row, skills: skills.map((s) => s.service), documents, ledger };
}
