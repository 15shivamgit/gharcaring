import "server-only";
import { and, count, eq, gte, isNull, ne } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { addresses, bookings, profiles, user } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { placeholderEmail } from "@/lib/auth/phone";
import { getSetting } from "@/lib/data/settings";
import { MAX_ADDRESSES } from "@/lib/data/addresses";
import { startOfDayIST } from "@/lib/bookings/slots";
import { addressInput } from "@/lib/validation/address";
import { adminCreateBookingInput, type AdminCreateBookingInput } from "@/lib/validation/booking";
import { IDEMPOTENCY_WINDOW_MS, insertBookingTx, lockBookingCustomer, lockCustomer, type CreatedBooking } from "./bookings";
import { writeAudit } from "./audit";
import { dispatchAfterCommit } from "./dispatch";
import { convertLeadTx } from "./leads";

/*
 * Assisted booking (P2-T14; 06-module-booking §11, ADR-019, FR-D-13). A customer calls or
 * WhatsApps; staff book for them. One transaction:
 *   lock the admin (daily cap) → find the customer by phone, or create the Better Auth user (phone
 *   marked verified, no password) + profile (name, verbal consent by this admin) → saved or new
 *   address → the same booking rules as the app (insertBookingTx) → audit row.
 * The customer later logs in with their own phone OTP, accepts the privacy notice once, and sees
 * the booking. Assisted bookings skip the customer's 5-a-day limit; each admin may make 50 a day.
 */

export const MAX_ASSISTED_PER_ADMIN_PER_DAY = 50;

export type AssistedBooking = CreatedBooking & { customerId: string; newCustomer: boolean };

type Clock = { now?: Date };

export async function adminCreateBooking(actor: Actor, input: AdminCreateBookingInput, { now = new Date() }: Clock = {}): Promise<AssistedBooking> {
  if (!hasPermission(actor, "booking.create_assisted")) throw new AppError("FORBIDDEN");
  const parsed = adminCreateBookingInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const data = parsed.data;
  let newAddress = null;
  if (data.newAddress !== undefined && data.newAddress !== null) {
    const address = addressInput.safeParse(data.newAddress);
    if (!address.success) throw new AppError("VALIDATION", address.error.message);
    newAddress = address.data;
  }
  const enabled = await getSetting("slots_enabled");

  const created = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // The cap: serialise this admin's assisted bookings, then count today's.
      await lockCustomer(tx, actor.userId);
      const [made] = await tx
        .select({ n: count() })
        .from(bookings)
        .where(and(eq(bookings.createdBy, actor.userId), ne(bookings.source, "app"), gte(bookings.createdAt, startOfDayIST(now))));
      if ((made?.n ?? 0) >= MAX_ASSISTED_PER_ADMIN_PER_DAY) throw new AppError("ASSISTED_LIMIT_REACHED");

      const { customerId, newCustomer } = await findOrCreateCustomer(tx, actor, data, now);
      await lockBookingCustomer(tx, customerId);

      // Same request again (double click, retry): hand back the first booking.
      if (data.clientRequestId) {
        const [existing] = await tx
          .select({ id: bookings.id, code: bookings.code, createdAt: bookings.createdAt })
          .from(bookings)
          .where(and(eq(bookings.customerId, customerId), eq(bookings.clientRequestId, data.clientRequestId)))
          .limit(1);
        if (existing) {
          if (now.getTime() - existing.createdAt.getTime() > IDEMPOTENCY_WINDOW_MS) throw new AppError("DUPLICATE_REQUEST");
          return { id: existing.id, code: existing.code, duplicate: true, customerId, newCustomer: false };
        }
      }

      let address: typeof addresses.$inferSelect | null = null;
      if (data.addressId) {
        [address = null] = await tx
          .select()
          .from(addresses)
          .where(and(eq(addresses.id, data.addressId), eq(addresses.userId, customerId), isNull(addresses.deletedAt)))
          .limit(1);
      } else if (newAddress) {
        const live = await tx
          .select({ id: addresses.id })
          .from(addresses)
          .where(and(eq(addresses.userId, customerId), isNull(addresses.deletedAt)));
        if (live.length >= MAX_ADDRESSES) throw new AppError("LIMIT_REACHED");
        const addressId = uuidv7();
        // Typed in by staff: no pin unless one was given (P4-T04, 03 `location_unconfirmed`).
        const unpinned = newAddress.lat === null || newAddress.lat === undefined;
        await tx.insert(addresses).values({ ...newAddress, id: addressId, userId: customerId, isDefault: live.length === 0, locationUnconfirmed: unpinned });
        [address = null] = await tx.select().from(addresses).where(eq(addresses.id, addressId));
      }
      // Only for the staff member's cities (AC-T01); the whole booking, customer included, rolls back.
      if (address && !hasPermission(actor, "booking.create_assisted", address.city)) throw new AppError("FORBIDDEN");

      const booking = await insertBookingTx(tx, {
        data,
        address,
        customerId,
        createdBy: actor.userId,
        source: data.source,
        actor: { type: "admin", id: actor.userId },
        now,
        enabled,
        // Staff are on the phone with the customer: a booking without a pin is flagged, not refused.
        requirePin: false,
        // P9-T09 (06 §18.3): a saved address's plan, when staff tick "Use plan" (a new address has none).
        customerPlanId: data.customerPlanId,
      });
      await writeAudit(tx, actor, {
        action: "booking.create",
        targetTable: "bookings",
        targetId: booking.id,
        payload: { source: data.source, customerId, newCustomer, newAddress: Boolean(newAddress), ...(data.customerPlanId ? { customerPlanId: data.customerPlanId } : {}) },
      });
      await convertLeadTx(tx, actor, data.leadId, { bookingId: booking.id });
      return { ...booking, customerId, newCustomer };
    }),
  );
  if (!created.duplicate) await dispatchAfterCommit(created.id, now); // auto-dispatch (P4-T07)
  return created;
}

type Parsed = ReturnType<typeof adminCreateBookingInput.parse>;

async function findOrCreateCustomer(tx: Tx, actor: Actor, data: Parsed, now: Date): Promise<{ customerId: string; newCustomer: boolean }> {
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
    .where(eq(user.phoneNumber, data.phone))
    .for("update");

  const consent = { verbalConsentAt: now, verbalConsentBy: actor.userId };

  if (!found) {
    if (!data.fullName) throw new AppError("NAME_REQUIRED");
    if (!data.verbalConsent) throw new AppError("CONSENT_REQUIRED");
    const id = uuidv7();
    await tx.insert(user).values({ id, name: data.fullName, email: placeholderEmail(data.phone), phoneNumber: data.phone, phoneNumberVerified: true });
    await tx.insert(profiles).values({ id, phone: data.phone, role: "customer", fullName: data.fullName, ...consent });
    return { customerId: id, newCustomer: true };
  }

  if (!found.profileId) {
    // Signed up but never reached the app (no profile yet): finish it the same way.
    if (!data.fullName) throw new AppError("NAME_REQUIRED");
    if (!data.verbalConsent) throw new AppError("CONSENT_REQUIRED");
    await tx.insert(profiles).values({ id: found.id, phone: data.phone, role: "customer", fullName: data.fullName, ...consent });
    return { customerId: found.id, newCustomer: false };
  }

  if (found.deletedAt || (found.role !== null && found.role !== "customer")) throw new AppError("NOT_A_CUSTOMER");
  const patch: Partial<typeof profiles.$inferInsert> = {};
  if (found.role === null) patch.role = "customer";
  if (!found.fullName) {
    if (!data.fullName) throw new AppError("NAME_REQUIRED");
    patch.fullName = data.fullName;
  }
  if (!found.consentAt && !found.verbalConsentAt) {
    if (!data.verbalConsent) throw new AppError("CONSENT_REQUIRED");
    Object.assign(patch, consent);
  }
  if (Object.keys(patch).length) await tx.update(profiles).set(patch).where(eq(profiles.id, found.id));
  return { customerId: found.id, newCustomer: false };
}
