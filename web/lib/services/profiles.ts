import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { mechanics, profiles, type Profile } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { getSetting } from "@/lib/data/settings";

/** Self-assignable roles. Admin is never self-assignable (03-data-model §4). */
const setRoleInput = z.enum(["customer", "mechanic"]);

/**
 * setRole(actor, role) — allowed once per user.
 * Locks the profile row so two parallel requests can't both set a role.
 * Choosing `mechanic` also creates their `mechanics` row (status `draft`) in the same
 * transaction, so a mechanic profile never exists without it (P2-T02). While partner sign-ups are
 * paused (`partner_signups_enabled` off, AC-T07) `mechanic` is refused with PARTNER_SIGNUPS_PAUSED.
 */
export async function setRole(actor: Actor, role: unknown): Promise<Profile> {
  const parsed = setRoleInput.safeParse(role);
  if (!parsed.success) throw new AppError("ROLE_NOT_ALLOWED");
  if (parsed.data === "mechanic" && !(await getSetting("partner_signups_enabled"))) throw new AppError("PARTNER_SIGNUPS_PAUSED");

  return requireDb().transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.id, actor.userId))
      .for("update");
    if (!current) throw new AppError("NOT_FOUND");
    if (current.role !== null) throw new AppError("ROLE_ALREADY_SET");

    await tx.update(profiles).set({ role: parsed.data }).where(eq(profiles.id, actor.userId));
    if (parsed.data === "mechanic") {
      await tx.insert(mechanics).values({ id: actor.userId, languages: [] });
    }
    return { ...current, role: parsed.data };
  });
}
