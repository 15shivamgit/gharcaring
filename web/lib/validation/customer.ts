import { z } from "zod";

/*
 * Customers CRM-lite input rules (AC-T05, 09 §6.2): tags, internal notes and the block reason.
 * The same rules run in the forms and in lib/services/customers.ts.
 */

/** Built-in tags; their labels are translated (admin.cu.tagLabels). Others show as typed. */
export const BUILTIN_TAGS = ["vip", "corporate", "frequent_canceller"] as const;
export const MAX_TAGS = 10;
export const TAG_MAX_LENGTH = 24;
export const NOTE_MAX_LENGTH = 1000;
export const REASON_MIN_LENGTH = 5;
export const REASON_MAX_LENGTH = 500;

const TAG = /^[a-z0-9_-]+$/;

/** "Bulk Order " → "bulk-order"; null when nothing valid is left. */
export function normaliseTag(input: string): string | null {
  const tag = input.trim().toLowerCase().replace(/\s+/g, "-").slice(0, TAG_MAX_LENGTH);
  return tag && TAG.test(tag) ? tag : null;
}

export const customerTagsInput = z
  .array(z.string().regex(TAG).max(TAG_MAX_LENGTH))
  .max(MAX_TAGS)
  .transform((tags) => [...new Set(tags)]);

export const customerNoteInput = z.string().trim().min(1).max(NOTE_MAX_LENGTH);

export const blockReasonInput = z.string().trim().min(REASON_MIN_LENGTH).max(REASON_MAX_LENGTH);

/** Stored tags (JSON, maybe null or odd) → a clean list. */
export function tagsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === "string") : [];
}
