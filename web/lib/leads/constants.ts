/*
 * Lead form limits (AC-T23, 09 §6.7b), shared by the forms in the browser and the zod schema in
 * lib/validation/lead.ts — kept apart so the public pages don't ship zod.
 */

/** The public forms. Each one has fixed sources and makes one or two lead types. */
export const LEAD_FORMS = ["contact", "callback", "partner", "area"] as const;
export type LeadForm = (typeof LEAD_FORMS)[number];

export const NAME_MAX_LENGTH = 80;
export const CONTACT_MESSAGE_MIN = 10;
export const CONTACT_MESSAGE_MAX = 1000;
export const SHORT_MESSAGE_MAX = 500;
export const LEAD_NOTE_MAX = 1000;
export const CLOSE_REASON_MIN = 5;
export const CLOSE_REASON_MAX = 200;
/** A follow-up can be set up to this many days ahead. */
export const FOLLOW_UP_MAX_DAYS = 90;
