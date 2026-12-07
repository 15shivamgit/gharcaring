import "server-only";
import { and, count, eq, inArray } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { mechanicSkills, mechanics, profiles, serviceCategories, stores, user } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { placeholderEmail } from "@/lib/auth/phone";
import { inHouseTechnicianInput, type InHouseTechnicianInput } from "@/lib/validation/mechanic";
import { lockAccountByPhone } from "./assisted-onboarding";
import { writeAudit } from "./audit";

/*
 * In-house technicians (P3-T15, ADR-028): salaried staff technicians, added by an admin and
 * approved at once — no self-registration, documents or payout details. In one transaction:
 *   find the account by phone, or create the Better Auth user (phone marked verified) → profile
 *   (role mechanic, name, privacy notice read out by this admin) → the mechanic row (in_house,
 *   approved, home store, the store's city) → skills → audit row.
 * The technician then logs in with their own phone OTP, accepts the privacy notice and picks a
 * language like any mechanic. They get no commission (P7-T04) and no earnings screen.
 */

export async function createInHouseTechnician(
  actor: Actor,
  input: InHouseTechnicianInput,
  { now = new Date() } = {},
): Promise<{ mechanicId: string; newAccount: boolean }> {
  if (!hasPermission(actor, "partner.approve")) throw new AppError("FORBIDDEN");
  const parsed = inHouseTechnicianInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const data = parsed.data;
  const consent = () => {
    if (!data.verbalConsent) throw new AppError("CONSENT_REQUIRED");
    return { verbalConsentAt: now, verbalConsentBy: actor.userId };
  };

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [store] = await tx.select({ city: stores.city, isActive: stores.isActive }).from(stores).where(eq(stores.id, data.storeId));
      if (!store?.isActive) throw new AppError("VALIDATION", "store");
      if (!hasPermission(actor, "partner.approve", store.city)) throw new AppError("FORBIDDEN"); // a store in their cities (AC-T01)
      const [skills] = await tx
        .select({ n: count() })
        .from(serviceCategories)
        .where(and(inArray(serviceCategories.id, data.categoryIds), eq(serviceCategories.isActive, true)));
      if ((skills?.n ?? 0) !== data.categoryIds.length) throw new AppError("VALIDATION", "category");

      const found = await lockAccountByPhone(tx, data.phone);
      let id: string;
      let newAccount = false;
      if (!found) {
        id = uuidv7();
        await tx.insert(user).values({ id, name: data.fullName, email: placeholderEmail(data.phone), phoneNumber: data.phone, phoneNumberVerified: true });
        await tx.insert(profiles).values({ id, phone: data.phone, role: "mechanic", fullName: data.fullName, ...consent() });
        newAccount = true;
      } else if (!found.profileId) {
        // Signed up but never reached the app (no profile yet).
        id = found.id;
        await tx.insert(profiles).values({ id, phone: data.phone, role: "mechanic", fullName: data.fullName, ...consent() });
      } else {
        if (found.deletedAt || (found.role !== null && found.role !== "mechanic")) throw new AppError("NOT_A_MECHANIC");
        id = found.id;
        const [existing] = await tx.select({ id: mechanics.id }).from(mechanics).where(eq(mechanics.id, id)).for("update");
        if (existing) throw new AppError("ALREADY_TECHNICIAN");
        const patch: Partial<typeof profiles.$inferInsert> = {};
        if (found.role === null) patch.role = "mechanic";
        if (!found.fullName) patch.fullName = data.fullName;
        if (!found.consentAt && !found.verbalConsentAt) Object.assign(patch, consent());
        if (Object.keys(patch).length) await tx.update(profiles).set(patch).where(eq(profiles.id, id));
      }

      await tx.insert(mechanics).values({
        id,
        status: "approved",
        employmentType: "in_house",
        storeId: data.storeId,
        baseCity: store.city,
        languages: ["hi"],
        onboardedBy: actor.userId,
        reviewedBy: actor.userId,
        reviewedAt: now,
      });
      await tx.insert(mechanicSkills).values(data.categoryIds.map((categoryId) => ({ mechanicId: id, categoryId })));
      await writeAudit(tx, actor, {
        action: "mechanic.create_in_house",
        targetTable: "mechanics",
        targetId: id,
        payload: { storeId: data.storeId, categoryIds: data.categoryIds, newAccount },
      });
      return { mechanicId: id, newAccount };
    }),
  );
}
