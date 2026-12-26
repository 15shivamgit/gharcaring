import type { StaffRole } from "@/lib/db/schema/enums";
import type { Actor, StaffAccess } from "./actor";

/*
 * Staff permissions (AC-T01, ADR-021, 09 §2). The matrix below is the source for migration 0021's
 * `role_permissions` rows (tests/db/360-staff-permissions.test.ts checks they still match); the
 * session reads the rows, so `hasPermission` checks what MySQL says.
 */

export const PERMISSIONS = [
  "dashboard.view",
  "booking.view",
  "booking.create_assisted",
  "booking.assign",
  "booking.cancel",
  "booking.override",
  "booking.export",
  "customer.view",
  "customer.note",
  "customer.block",
  "partner.view",
  "partner.onboard_assisted",
  "partner.approve",
  "partner.suspend",
  "quality.reviews_moderate",
  "complaint.manage",
  "catalog.edit",
  "areas.edit",
  "payment.view",
  "payment.refund",
  "payout.manage",
  "cms.edit",
  "cms.publish",
  "comms.templates",
  "comms.broadcast",
  "reports.view",
  "settings.edit",
  "flags.edit",
  "staff.manage",
  "audit.view",
  "privacy.requests",
  "lead.view",
  "lead.manage",
  "subscriber.manage",
  "subscriber.export",
  "coupon.manage",
  "plan.manage",
  "plan.sell",
  "chat.moderate",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const BOOKING_DESK: Permission[] = ["booking.view", "booking.create_assisted", "booking.assign", "booking.cancel"];

/** 09 §2 "Permission matrix (v1)". `field_agent` approving behind `field_can_approve` is in canApprovePartner. */
export const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  super_admin: PERMISSIONS,
  ops_manager: [
    "dashboard.view",
    ...BOOKING_DESK,
    "booking.override",
    "booking.export",
    "customer.view",
    "customer.note",
    "customer.block",
    "partner.view",
    "partner.onboard_assisted",
    "partner.approve",
    "partner.suspend",
    "quality.reviews_moderate",
    "complaint.manage",
    "catalog.edit",
    "areas.edit",
    "payment.view",
    "comms.templates",
    "comms.broadcast",
    "reports.view",
    "audit.view",
    "lead.view",
    "lead.manage",
    "subscriber.manage",
    "subscriber.export",
    "coupon.manage",
    "plan.manage",
    "plan.sell",
    "chat.moderate",
  ],
  ops_agent: ["dashboard.view", ...BOOKING_DESK, "customer.view", "customer.note", "partner.view", "quality.reviews_moderate", "complaint.manage", "reports.view", "lead.view", "lead.manage", "plan.sell", "chat.moderate"],
  field_agent: ["dashboard.view", "partner.view", "partner.onboard_assisted"],
  finance: ["dashboard.view", "booking.view", "booking.export", "customer.view", "partner.view", "payment.view", "payment.refund", "payout.manage", "reports.view"],
  content_editor: ["dashboard.view", "cms.edit", "cms.publish", "comms.templates", "reports.view"],
};

/** The staff access of an admin whose staff row is active, else null. */
export function staffOf(actor: Actor | null | undefined): StaffAccess | null {
  return actor?.role === "admin" && actor.staff ? actor.staff : null;
}

/** Any active staff member (e.g. "audit this", "cancelled by staff"). */
export function isStaff(actor: Actor | null | undefined): boolean {
  return staffOf(actor) !== null;
}

/** A record with no city (a partner who hasn't picked one yet) is in every scope. */
export function inCityScope(staff: StaffAccess, city: string | null): boolean {
  return city === null || staff.cities.length === 0 || staff.cities.includes(city);
}

/**
 * May this actor do `permission` — and, when the record has a city (pass it, even null), there?
 * Leave `city` out only for things without one (settings, the catalog) or before a list query
 * that filters by cityScope().
 */
export function hasPermission(actor: Actor | null | undefined, permission: Permission, city?: string | null): boolean {
  const staff = staffOf(actor);
  if (!staff || !staff.permissions.includes(permission)) return false;
  return city === undefined || inCityScope(staff, city);
}

/** The cities a list must be limited to, or null for all of them. */
export function cityScope(actor: Actor | null | undefined): string[] | null {
  const staff = staffOf(actor);
  return staff && staff.cities.length > 0 ? staff.cities : null;
}

/** `partner.approve`, or a field agent (in their cities) while `field_can_approve` is on (09 §2). */
export function canApprovePartner(actor: Actor | null | undefined, fieldCanApprove: boolean, city?: string | null): boolean {
  if (hasPermission(actor, "partner.approve", city)) return true;
  const staff = staffOf(actor);
  return fieldCanApprove && staff?.role === "field_agent" && (city === undefined || inCityScope(staff, city));
}

/** Roles that see phone numbers masked in lists, the palette and exports, with a logged "Show" (09 §2). */
const MASKED_PHONE_ROLES: readonly StaffRole[] = ["ops_agent", "field_agent"];

/** Does this staff member see full phone numbers in lists? Non-staff never do. */
export function seesFullPhones(actor: Actor | null | undefined): boolean {
  const staff = staffOf(actor);
  return staff !== null && !MASKED_PHONE_ROLES.includes(staff.role);
}
