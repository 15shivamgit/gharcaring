import "server-only";
import { desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { profiles, type Profile } from "@/lib/db/schema";
import { appLocales } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/*
 * Profiles data access (03-data-model §3a): own row; staff can read all.
 * `role` changes only through setRole (lib/services/profiles.ts); `phone` only from auth.
 */

/** Creates the profile for a login if it doesn't exist yet, then returns it. Idempotent. */
export async function ensureProfile(userId: string, phone: string): Promise<Profile> {
  const db = requireDb();
  await db
    .insert(profiles)
    .values({ id: userId, phone })
    .onDuplicateKeyUpdate({ set: { id: sql`id` } });
  const [row] = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
  if (!row) throw new AppError("NOT_FOUND", "Profile could not be created");
  return row;
}

export async function getOwnProfile(actor: Actor): Promise<Profile> {
  const [row] = await requireDb()
    .select()
    .from(profiles)
    .where(eq(profiles.id, actor.userId))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Own profile, or any profile for staff who may see customers. */
export async function getProfile(actor: Actor, profileId: string): Promise<Profile> {
  if (profileId !== actor.userId && !hasPermission(actor, "customer.view")) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select()
    .from(profiles)
    .where(eq(profiles.id, profileId))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Fields a user may change on their own profile. `.strict()` rejects role/phone/anything else. */
export const updateOwnProfileInput = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    preferredLocale: z.enum(appLocales).optional(),
    /** The user picked the language themselves (not just onboarded in it): stamps `locale_chosen_at`. */
    localeChosen: z.literal(true).optional(),
    consentVersion: z.string().trim().min(1).max(20).optional(),
  })
  .strict();

export async function updateOwnProfile(actor: Actor, input: unknown): Promise<Profile> {
  const parsed = updateOwnProfileInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const { fullName, preferredLocale, localeChosen, consentVersion } = parsed.data;

  const changes: Partial<typeof profiles.$inferInsert> = {};
  if (fullName !== undefined) changes.fullName = fullName;
  if (preferredLocale !== undefined) changes.preferredLocale = preferredLocale;
  if (localeChosen) changes.localeChosenAt = new Date();
  if (consentVersion !== undefined) {
    changes.consentVersion = consentVersion;
    changes.consentAt = new Date();
  }
  if (Object.keys(changes).length > 0) {
    await requireDb().update(profiles).set(changes).where(eq(profiles.id, actor.userId));
  }
  return getOwnProfile(actor);
}

/** Staff list (newest first). Soft-deleted profiles are hidden. */
export async function listProfiles(
  actor: Actor,
  { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<Profile[]> {
  if (!hasPermission(actor, "customer.view")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select()
    .from(profiles)
    .where(isNull(profiles.deletedAt))
    .orderBy(desc(profiles.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200))
    .offset(Math.max(offset, 0));
}
