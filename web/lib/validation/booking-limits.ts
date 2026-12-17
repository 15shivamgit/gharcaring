/*
 * Booking text limits shared by lib/validation/booking.ts and the wizard's client parts, in a
 * module without zod so the schema library never ships to the browser (P8-T06, guides/04).
 */

export const MAX_ISSUE_TAGS = 10;
export const ISSUE_NOTE_MAX = 500;
export const CANCEL_REASON_MAX = 500;
