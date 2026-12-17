/*
 * Complaint limits shared by lib/complaints/rules.ts and the report form, in a module without
 * zod so the schema library never ships to the browser (P8-T06, guides/04).
 */

export const COMPLAINT_TEXT_MIN = 10;
export const COMPLAINT_TEXT_MAX = 1000;
export const MAX_COMPLAINT_PHOTOS = 3;
