import { z } from "zod";
import { privacyRequestChannels, privacyRequestTypes } from "@/lib/db/schema/enums";
import { PRIVACY_TEXT_MAX } from "@/lib/admin/privacy";

/*
 * Privacy request input rules (AC-T16, 09 §6.8), shared by the forms' limits and
 * lib/services/privacy-requests.ts.
 */

export const privacyRequestInput = z.object({
  type: z.enum(privacyRequestTypes),
  channel: z.enum(privacyRequestChannels),
  details: z.string().trim().max(PRIVACY_TEXT_MAX).default(""),
});

/** Marking done needs a note for a correction; a rejection always needs the reason. */
export const privacyResolutionInput = z.string().trim().min(1).max(PRIVACY_TEXT_MAX);
export const privacyOptionalNote = z.string().trim().max(PRIVACY_TEXT_MAX).default("");
