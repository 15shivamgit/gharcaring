// Enum value lists (03-data-model §1). Append new values at the end only — never reorder or rename.

export const userRoles = ["customer", "mechanic", "admin"] as const;
export type UserRole = (typeof userRoles)[number];

export const appLocales = ["en", "hi"] as const;
export type AppLocale = (typeof appLocales)[number];

/** `files.kind` — decides who may read a file (03-data-model §6). */
export const fileKinds = ["avatar", "mechanic_doc", "booking_photo", "cms_media"] as const;
export type FileKind = (typeof fileKinds)[number];

// Mechanics (P2-T02)
export const mechanicStatuses = ["draft", "pending_review", "approved", "rejected", "suspended"] as const;
export type MechanicStatus = (typeof mechanicStatuses)[number];

export const employmentTypes = ["in_house", "partner"] as const;
export type EmploymentType = (typeof employmentTypes)[number];

// Bookings (P2-T02, 06-module-booking.md)
export const bookingStatuses = [
  "pending",
  "assigned",
  "on_the_way",
  "arrived",
  "inspecting",
  "estimate_sent",
  "in_repair",
  "completed",
  "cancelled",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const timeSlots = ["09_12", "12_15", "15_18", "18_20"] as const;
export type TimeSlot = (typeof timeSlots)[number];

export const paymentStatuses = ["unpaid", "paid", "refunded", "partially_refunded"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export const actorTypes = ["customer", "mechanic", "admin", "system"] as const;
export type ActorType = (typeof actorTypes)[number];

export const bookingSources = ["app", "phone", "whatsapp", "walk_in"] as const;
export type BookingSource = (typeof bookingSources)[number];

export const photoKinds = ["problem", "before", "after"] as const;
export type PhotoKind = (typeof photoKinds)[number];
