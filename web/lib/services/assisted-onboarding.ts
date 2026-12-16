import "server-only";
import { eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { mechanics, profiles, user } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { placeholderEmail } from "@/lib/auth/phone";
import { isEditable } from "@/lib/mechanics/application";
import { startAssistedOnboardingInput, type StartAssistedOnboardingInput } from "@/lib/validation/mechanic";
import { writeAudit } from "./audit";
import { convertLeadTx } from "./leads";

/*
 * Assisted partner onboarding (P3-T14, FR-D-14, ADR-019): field staff register a mechanic on
 * their phone during a visit. This starts it, in one transaction:
 *   find the account by phone, or create the Better Auth user (phone marked verified, no
 *   password) → profile (role mechanic, name, privacy notice read out by this admin) → the draft
 *   application with `onboarded_by` → audit row.
 * The wizard steps then go through lib/services/mechanics.ts with `{ onBehalfOf }`. The mechanic
 * later logs in with their own phone OTP, accepts the privacy notice and picks their language.
 */

export type AssistedOnboarding = {
  mechanicId: string;
  /** False when the application is already submitted, approved or suspended: open the partner page. */
  editable: boolean;
  newAccount: boolean;
};

/** The Better Auth user with this phone and their profile (if any), locked for the transaction. */
export async function lockAccountByPhone(tx: Tx, phone: string) {
  const [found] = await tx
    .select({
      id: user.id,
      profileId: profiles.id,
      role: profiles.role,
      fullName: profiles.fullName,
      consentAt: profiles.consentAt,
      verbalConsentAt: profiles.verbalConsentAt,
      deletedAt: profiles.deletedAt,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.id, user.id))
    .where(eq(user.phoneNumber, phone))
    .for("update");
  return found;
}

export async function startAssistedOnboarding(actor: Actor, input: StartAssistedOnboardingInput, { now = new Date() } = {}): Promise<AssistedOnboarding> {
  if (!hasPermission(actor, "partner.onboard_assisted")) throw new AppError("FORBIDDEN");
  const parsed = startAssistedOnboardingInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const data = parsed.data;

  const name = () => {
    if (!data.fullName) throw new AppError("NAME_REQUIRED");
    return data.fullName;
  };
  const consent = () => {
    if (!data.verbalConsent) throw new AppError("CONSENT_REQUIRED");
    return { verbalConsentAt: now, verbalConsentBy: actor.userId };
  };

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const found = await lockAccountByPhone(tx, data.phone);

      let id: string;
      let newAccount = false;
      if (!found) {
        id = uuidv7();
        const fullName = name();
        await tx.insert(user).values({ id, name: fullName, email: placeholderEmail(data.phone), phoneNumber: data.phone, phoneNumberVerified: true });
        await tx.insert(profiles).values({ id, phone: data.phone, role: "mechanic", fullName, ...consent() });
        newAccount = true;
      } else if (!found.profileId) {
        // Signed up but never reached the app (no profile yet): finish it the same way.
        id = found.id;
        await tx.insert(profiles).values({ id, phone: data.phone, role: "mechanic", fullName: name(), ...consent() });
      } else {
        if (found.deletedAt || (found.role !== null && found.role !== "mechanic")) throw new AppError("NOT_A_MECHANIC");
        id = found.id;
        const [application] = await tx.select({ status: mechanics.status, baseCity: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, id)).for("update");
        // An applicant who already chose another city is that city's staff's to help (P8-T05).
        if (application && !hasPermission(actor, "partner.onboard_assisted", application.baseCity)) throw new AppError("NOT_FOUND");
        if (application && !isEditable(application.status)) return { mechanicId: id, editable: false, newAccount };
        const patch: Partial<typeof profiles.$inferInsert> = {};
        if (found.role === null) patch.role = "mechanic";
        if (!found.fullName) patch.fullName = name();
        if (!found.consentAt && !found.verbalConsentAt) Object.assign(patch, consent());
        if (Object.keys(patch).length) await tx.update(profiles).set(patch).where(eq(profiles.id, id));
      }

      // The application: new, or a draft/rejected one (self-started) that staff now help with.
      const [application] = await tx.select({ onboardedBy: mechanics.onboardedBy }).from(mechanics).where(eq(mechanics.id, id));
      if (!application) await tx.insert(mechanics).values({ id, languages: [], onboardedBy: actor.userId });
      else if (!application.onboardedBy) await tx.update(mechanics).set({ onboardedBy: actor.userId }).where(eq(mechanics.id, id));

      await writeAudit(tx, actor, { action: "mechanic.onboard", targetTable: "mechanics", targetId: id, payload: { newAccount } });
      await convertLeadTx(tx, actor, data.leadId, { mechanicId: id });
      return { mechanicId: id, editable: true, newAccount };
    }),
  );
}
