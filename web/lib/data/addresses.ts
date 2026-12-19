import "server-only";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { requireDb, type Db } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { addresses, profiles, type Address } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { addressInput } from "@/lib/validation/address";

/*
 * Addresses (03-data-model §3 / §3a): the owner reads and writes their own; staff can read.
 *
 * Exactly one live address per user is the default (when they have any). Every write runs in a
 * transaction that first locks the owner's profile row, so two parallel requests (two tabs,
 * a double tap) can't both leave a default or pass the limit check. InnoDB gap locks can still make
 * two *different* users' writes deadlock under load; MySQL rolls the loser back whole, so every
 * write is retried with withTxRetry.
 * Deleting is a soft delete: bookings reference addresses and keep their own snapshot.
 */

/** Plenty for home, office, parents, shop…; stops runaway inserts. */
export const MAX_ADDRESSES = 20;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const live = (userId: string) => and(eq(addresses.userId, userId), isNull(addresses.deletedAt));

/** Own live addresses: default first, then newest. */
export async function listOwnAddresses(actor: Actor): Promise<Address[]> {
  return requireDb()
    .select()
    .from(addresses)
    .where(live(actor.userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
}

/** Staff view of a customer's addresses (customer page, or a phone booking for them). */
export async function listAddressesForUser(actor: Actor, userId: string): Promise<Address[]> {
  if (!hasPermission(actor, "customer.view") && !hasPermission(actor, "booking.create_assisted")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select()
    .from(addresses)
    .where(live(userId))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
}

/**
 * One live address: the owner's, or any for staff. Someone else's address answers NOT_FOUND
 * (not FORBIDDEN), so ids can't be probed.
 */
export async function getAddress(actor: Actor, id: string): Promise<Address> {
  const [row] = await requireDb()
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, id), isNull(addresses.deletedAt)))
    .limit(1);
  if (!row || (row.userId !== actor.userId && !hasPermission(actor, "customer.view"))) throw new AppError("NOT_FOUND");
  return row;
}

/** The owner's default address, if any (booking flow, Phase 2). */
export async function getDefaultAddress(actor: Actor): Promise<Address | null> {
  const [row] = await requireDb()
    .select()
    .from(addresses)
    .where(and(live(actor.userId), eq(addresses.isDefault, true)))
    .limit(1);
  return row ?? null;
}

function parse(input: unknown) {
  const parsed = addressInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

/** Locks the owner's profile row: serialises all address writes for that user. */
async function lockOwner(tx: Tx, userId: string) {
  const [owner] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("update");
  if (!owner) throw new AppError("NOT_FOUND");
}

/** The caller's own live address inside a write transaction, or NOT_FOUND. */
async function ownForUpdate(tx: Tx, actor: Actor, id: string): Promise<Address> {
  const [row] = await tx
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, id), live(actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

async function clearDefault(tx: Tx, userId: string, exceptId: string) {
  await tx
    .update(addresses)
    .set({ isDefault: false })
    .where(and(live(userId), eq(addresses.isDefault, true), ne(addresses.id, exceptId)));
}

/**
 * P4-T04 (03 `addresses.location_unconfirmed`): the customer's form must send a pin
 * (`requirePin`, else `LOCATION_REQUIRED`) unless their map wasn't available. An address left
 * without a pin is `location_unconfirmed`; a pin — new or kept — clears it.
 */
function pinState(lat: number | null | undefined, keptPin: boolean, requirePin: boolean) {
  // Not given → the saved pin stays (an edit); null → removed.
  const pinned = lat === undefined ? keptPin : lat !== null;
  if (!pinned && requirePin) throw new AppError("LOCATION_REQUIRED");
  return { locationUnconfirmed: !pinned };
}

/**
 * Adds an address for the caller. The first address is always the default; later ones become
 * the default when `makeDefault` is set. `requirePin`: the customer's form (P4-T04).
 */
export async function createAddress(
  actor: Actor,
  input: unknown,
  { makeDefault = false, requirePin = false }: { makeDefault?: boolean; requirePin?: boolean } = {},
): Promise<Address> {
  const values = { ...parse(input) };
  const id = uuidv7();
  const pin = pinState(values.lat, false, requirePin);

  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockOwner(tx, actor.userId);
      const existing = await tx.select({ id: addresses.id }).from(addresses).where(live(actor.userId));
      if (existing.length >= MAX_ADDRESSES) throw new AppError("LIMIT_REACHED");

      const isDefault = makeDefault || existing.length === 0;
      if (isDefault) await clearDefault(tx, actor.userId, id);
      await tx.insert(addresses).values({ ...values, ...pin, id, userId: actor.userId, isDefault });
    }),
  );
  return getAddress(actor, id);
}

/**
 * Edits the caller's own address (all fields; the default flag changes only via setDefaultAddress).
 * No pin in `input` keeps the saved one; `requirePin` as for createAddress.
 */
export async function updateAddress(actor: Actor, id: string, input: unknown, { requirePin = false }: { requirePin?: boolean } = {}): Promise<Address> {
  const values = parse(input);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockOwner(tx, actor.userId);
      const row = await ownForUpdate(tx, actor, id);
      const pin = pinState(values.lat, row.lat !== null && row.lng !== null, requirePin);
      await tx.update(addresses).set({ ...values, ...pin }).where(eq(addresses.id, id));
    }),
  );
  return getAddress(actor, id);
}

/** Makes one of the caller's addresses the default and clears the old one, atomically. */
export async function setDefaultAddress(actor: Actor, id: string): Promise<Address> {
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockOwner(tx, actor.userId);
      await ownForUpdate(tx, actor, id);
      await clearDefault(tx, actor.userId, id);
      await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, id));
    }),
  );
  return getAddress(actor, id);
}

/**
 * Soft-deletes the caller's address. If it was the default, the newest remaining address
 * takes over, so a user with addresses always has a default.
 */
export async function deleteAddress(actor: Actor, id: string): Promise<void> {
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockOwner(tx, actor.userId);
      const row = await ownForUpdate(tx, actor, id);
      await tx.update(addresses).set({ deletedAt: new Date(), isDefault: false }).where(eq(addresses.id, id));

      if (row.isDefault) {
        const [next] = await tx
          .select({ id: addresses.id })
          .from(addresses)
          .where(live(actor.userId))
          .orderBy(desc(addresses.createdAt))
          .limit(1);
        if (next) await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id));
      }
    }),
  );
}
