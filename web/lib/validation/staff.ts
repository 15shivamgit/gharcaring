import { z } from "zod";
import { staffRoles } from "@/lib/db/schema/enums";
import { CITIES } from "@/lib/catalog/cities";
import { indianMobile } from "./booking";

/*
 * Staff & roles input rules (AC-T17, 09 §6.8), used by lib/services/staff.ts. Cities are the
 * English names from lib/catalog/cities.ts; none = every city.
 */

const cityNames = CITIES.map((c) => c.en) as [string, ...string[]];

export const staffCities = z
  .array(z.enum(cityNames))
  .max(cityNames.length)
  .transform((list) => [...new Set(list)].sort((a, b) => a.localeCompare(b)));

export const staffAccessInput = z.object({
  staffRole: z.enum(staffRoles),
  cities: staffCities,
});

export const staffInviteInput = staffAccessInput.extend({
  phone: indianMobile,
  fullName: z.string().trim().min(2).max(80),
});

/** Why someone was deactivated or their two-step sign-in reset (for the audit log). */
export const staffDeactivateReason = z.string().trim().min(1).max(500);

export type StaffAccessInput = z.input<typeof staffAccessInput>;
export type StaffInviteInput = z.input<typeof staffInviteInput>;
