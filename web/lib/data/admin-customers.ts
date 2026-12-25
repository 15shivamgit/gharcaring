import "server-only";
import { and, asc, count, desc, eq, exists, inArray, isNull, like, or, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { addresses, bookings, customerNotes, payments, profiles, reviews, serviceCategories, user, type Address } from "@/lib/db/schema";
import { alias } from "drizzle-orm/mysql-core";
import type { AppLocale, BookingStatus, PaymentMethod, PaymentPayee, TimeSlot, UserRole } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { tagsOf } from "@/lib/validation/customer";
import { usablePlansAt, type UsablePlan } from "@/lib/data/plan-visits";
import type { AdminCustomerSort } from "@/lib/admin/customer-filters";

/*
 * Staff lookup of a caller by phone (P2-T14, 06 §11 step 1): who they are, their saved addresses
 * and recent bookings, so an assisted booking can reuse them. Staff only.
 */

export type CallerLookup =
  | { found: false; phone: string }
  | {
      found: true;
      phone: string;
      id: string;
      fullName: string | null;
      role: UserRole | null;
      /** Technician / staff numbers, deleted or blocked accounts can't get a customer booking. */
      bookable: boolean;
      /** Staff blocked this customer (AC-T05): the form says so instead of the generic message. */
      blocked: boolean;
      /** Privacy notice accepted in the app, or verbal consent recorded by staff. */
      hasConsent: boolean;
      addresses: Address[];
      bookingCount: number;
      recent: { id: string; code: string; status: BookingStatus; scheduledDate: string; timeSlot: TimeSlot; categoryEn: string; categoryHi: string }[];
      /** P9-T09 (06 §18.3): usable plans at those saved addresses ("Use plan" in the form). */
      plans: UsablePlan[];
    };

export async function findCallerByPhone(actor: Actor, phone: string): Promise<CallerLookup> {
  if (!hasPermission(actor, "booking.create_assisted")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [row] = await db
    .select({
      id: user.id,
      fullName: profiles.fullName,
      role: profiles.role,
      consentAt: profiles.consentAt,
      verbalConsentAt: profiles.verbalConsentAt,
      deletedAt: profiles.deletedAt,
      isBlocked: profiles.isBlocked,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.id, user.id))
    .where(eq(user.phoneNumber, phone))
    .limit(1);
  if (!row) return { found: false, phone };

  // Saved addresses and bookings only for a customer number, and only in the agent's cities
  // (P8-T05): the lookup must not show more than the customer's admin page would.
  const customer = row.role === null || row.role === "customer";
  const scope = cityScope(actor);
  const none = sql`FALSE`;
  const addressScope = !customer ? none : scope ? inArray(addresses.city, scope) : undefined;
  const bookingScope = !customer ? none : scope ? inArray(bookings.city, scope) : undefined;
  const [saved, [total], recent] = await Promise.all([
    db
      .select()
      .from(addresses)
      .where(and(eq(addresses.userId, row.id), isNull(addresses.deletedAt), addressScope))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt)),
    db.select({ n: count() }).from(bookings).where(and(eq(bookings.customerId, row.id), bookingScope)),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        status: bookings.status,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        categoryEn: serviceCategories.nameEn,
        categoryHi: serviceCategories.nameHi,
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(eq(bookings.customerId, row.id), bookingScope))
      .orderBy(desc(bookings.id))
      .limit(5),
  ]);

  return {
    found: true,
    phone,
    id: row.id,
    fullName: row.fullName ?? null,
    role: row.role ?? null,
    bookable: !row.deletedAt && !row.isBlocked && (row.role === null || row.role === "customer"),
    blocked: Boolean(row.isBlocked),
    hasConsent: Boolean(row.consentAt || row.verbalConsentAt),
    addresses: saved,
    bookingCount: Number(total?.n ?? 0),
    recent,
    plans: customer ? await usablePlansAt(row.id, saved.map((a) => a.id)) : [],
  };
}

// ── Customers module (AC-T05, 09 §6.2) ─────────────────────────────────────────

export type { AdminCustomerSort };
export const CUSTOMER_PAGE_SIZE = 25;

export type AdminCustomerFilters = {
  /** Name, a full mobile, or its last 4+ digits. */
  q?: string;
  tag?: string;
  status?: "active" | "blocked";
  sort?: AdminCustomerSort;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

const author = alias(profiles, "note_author");
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

// Per-customer figures, as correlated subqueries on `profiles`. Written with explicit aliases:
// in a select list Drizzle leaves column names unqualified, which MySQL finds ambiguous here.
const bookingCount = sql<number>`(SELECT COUNT(*) FROM bookings cb WHERE cb.customer_id = profiles.id)`;
const lastBookingAt = sql<Date | null>`(SELECT MAX(cb.created_at) FROM bookings cb WHERE cb.customer_id = profiles.id)`;
/** Captured payments on their bookings (cash / UPI now, Razorpay from Phase 7). */
const lifetimePaise = sql<number>`(SELECT COALESCE(SUM(cp.amount_paise), 0) FROM payments cp INNER JOIN bookings cb ON cb.id = cp.booking_id WHERE cb.customer_id = profiles.id AND cp.status = 'captured')`;
const ratingAvg = sql<string | null>`(SELECT AVG(cr.rating) FROM reviews cr WHERE cr.customer_id = profiles.id)`;
/** Their latest booking's city, else their default (or newest) saved address's. */
const customerCity = sql<string | null>`COALESCE(
  (SELECT cb.city FROM bookings cb WHERE cb.customer_id = profiles.id ORDER BY cb.id DESC LIMIT 1),
  (SELECT ca.city FROM addresses ca WHERE ca.user_id = profiles.id AND ca.deleted_at IS NULL ORDER BY ca.is_default DESC, ca.created_at DESC LIMIT 1)
)`;

/** City-scoped staff: customers with a booking or a saved address in their cities (09 §6.2). */
function inStaffCities(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  if (!scope) return undefined;
  const db = requireDb();
  return or(
    exists(db.select({ one: sql`1` }).from(bookings).where(and(eq(bookings.customerId, profiles.id), inArray(bookings.city, scope)))),
    exists(
      db
        .select({ one: sql`1` })
        .from(addresses)
        .where(and(eq(addresses.userId, profiles.id), isNull(addresses.deletedAt), inArray(addresses.city, scope))),
    ),
  );
}

const isCustomer = and(eq(profiles.role, "customer"), isNull(profiles.deletedAt));

function customerSearch(q: string): SQL | undefined {
  const compact = q.replace(/[\s-]/g, "");
  const full = compact.match(/^(?:\+?91)?([6-9]\d{9})$/);
  if (full) return eq(profiles.phone, `+91${full[1]}`);
  if (/^\d{4,}$/.test(compact)) return like(profiles.phone, `%${compact}`);
  return q.trim().length >= 2 ? like(profiles.fullName, `%${escapeLike(q.trim())}%`) : undefined;
}

function customerOrder({ sort, dir }: AdminCustomerFilters): SQL[] {
  const by = dir === "asc" ? asc : desc;
  if (sort === "last_booking") return [by(lastBookingAt), by(profiles.createdAt)];
  if (sort === "bookings") return [by(bookingCount), by(profiles.createdAt)];
  if (sort === "ltv") return [by(lifetimePaise), by(profiles.createdAt)];
  return [by(profiles.createdAt), by(profiles.id)];
}

const listFields = {
  id: profiles.id,
  name: profiles.fullName,
  phone: profiles.phone,
  tags: profiles.tags,
  isBlocked: profiles.isBlocked,
  createdAt: profiles.createdAt,
  bookings: bookingCount,
  lastBookingAt,
  lifetimePaise,
  ratingAvg,
  city: customerCity,
};

type RawCustomer = { tags: unknown; bookings: number | string; lifetimePaise: number | string; ratingAvg: string | number | null; lastBookingAt: Date | string | null };

type Figures = { tags: string[]; bookings: number; lifetimePaise: number; ratingAvg: number | null; lastBookingAt: Date | null };

/** Raw SQL figures → numbers, dates and a clean tag list. */
function figures<T extends RawCustomer>(row: T): Omit<T, keyof RawCustomer> & Figures {
  return {
    ...row,
    tags: tagsOf(row.tags),
    bookings: Number(row.bookings),
    lifetimePaise: Number(row.lifetimePaise),
    ratingAvg: row.ratingAvg === null ? null : Math.round(Number(row.ratingAvg) * 10) / 10,
    lastBookingAt: row.lastBookingAt === null ? null : new Date(row.lastBookingAt),
  };
}

/** Staff customers table: search, tag, status, sort, page-numbered with a total. */
export async function listCustomersForAdmin(actor: Actor, filters: AdminCustomerFilters = {}) {
  if (!hasPermission(actor, "customer.view")) throw new AppError("FORBIDDEN");
  const pageSize = Math.min(Math.max(filters.pageSize ?? CUSTOMER_PAGE_SIZE, 1), 100);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const where: (SQL | undefined)[] = [isCustomer, inStaffCities(actor)];
  if (filters.q?.trim()) where.push(customerSearch(filters.q) ?? sql`FALSE`);
  if (filters.tag) where.push(sql`JSON_CONTAINS(${profiles.tags}, JSON_QUOTE(${filters.tag}))`);
  if (filters.status) where.push(eq(profiles.isBlocked, filters.status === "blocked"));
  const condition = and(...where);

  const db = requireDb();
  const [rows, [totalRow]] = await Promise.all([
    db
      .select(listFields)
      .from(profiles)
      .where(condition)
      .orderBy(...customerOrder(filters))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(profiles).where(condition),
  ]);
  return { items: rows.map(figures), total: Number(totalRow?.n ?? 0), page, pageSize };
}

export type AdminCustomerRow = Awaited<ReturnType<typeof listCustomersForAdmin>>["items"][number];

/** Tags in use, for the filter (most used first). */
export async function listCustomerTagsForAdmin(actor: Actor): Promise<string[]> {
  if (!hasPermission(actor, "customer.view")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({ tags: profiles.tags })
    .from(profiles)
    .where(and(isCustomer, sql`${profiles.tags} IS NOT NULL`, inStaffCities(actor)));
  const counts = new Map<string, number>();
  for (const row of rows) for (const tag of tagsOf(row.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

/**
 * A customer this staff member may see, else NOT_FOUND (missing, not a customer, or outside their
 * cities). The services use it too.
 */
export async function requireCustomerInScope(actor: Actor, customerId: string, permission: "customer.view" | "customer.note" | "customer.block" = "customer.view") {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({ id: profiles.id })
    .from(profiles)
    // A customer who deleted their account still opens (its state, the DPDP export; P8-T02).
    .where(and(eq(profiles.id, customerId), eq(profiles.role, "customer"), inStaffCities(actor)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
}

/** The profile page's header and overview. */
export async function getCustomerForAdmin(actor: Actor, customerId: string) {
  await requireCustomerInScope(actor, customerId);
  const db = requireDb();
  const blocker = alias(profiles, "blocker");
  const [[row], [counts]] = await Promise.all([
    db
      .select({
        ...listFields,
        preferredLocale: profiles.preferredLocale,
        blockedReason: profiles.blockedReason,
        blockedAt: profiles.blockedAt,
        blockedByName: blocker.fullName,
        deletedAt: profiles.deletedAt,
        anonymisedAt: profiles.anonymisedAt,
      })
      .from(profiles)
      .leftJoin(blocker, eq(blocker.id, profiles.blockedBy))
      .where(eq(profiles.id, customerId)),
    db
      .select({
        completed: sql<number>`SUM(${bookings.status} = 'completed')`,
        cancelledByThem: sql<number>`SUM(${bookings.status} = 'cancelled' AND ${bookings.cancelledBy} = 'customer')`,
        ratings: sql<number>`(SELECT COUNT(*) FROM ${reviews} WHERE ${reviews.customerId} = ${customerId})`,
      })
      .from(bookings)
      .where(eq(bookings.customerId, customerId)),
  ]);
  return {
    ...figures(row!),
    preferredLocale: row!.preferredLocale as AppLocale,
    deletedAt: row!.deletedAt,
    anonymisedAt: row!.anonymisedAt,
    completed: Number(counts?.completed ?? 0),
    cancelledByThem: Number(counts?.cancelledByThem ?? 0),
    ratings: Number(counts?.ratings ?? 0),
  };
}

export type AdminCustomer = Awaited<ReturnType<typeof getCustomerForAdmin>>;

/** Recorded payments on their bookings, newest first (the Payments tab). */
export async function listCustomerPayments(actor: Actor, customerId: string) {
  await requireCustomerInScope(actor, customerId);
  return requireDb()
    .select({
      id: payments.id,
      bookingId: bookings.id,
      code: bookings.code,
      amountPaise: payments.amountPaise,
      method: sql<PaymentMethod>`${payments.method}`,
      status: payments.status,
      paidTo: sql<PaymentPayee>`${payments.paidTo}`,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .where(eq(bookings.customerId, customerId))
    .orderBy(desc(payments.createdAt))
    .limit(200);
}

/** Internal notes, newest first, with the author's name. */
export async function listCustomerNotes(actor: Actor, customerId: string) {
  await requireCustomerInScope(actor, customerId);
  return requireDb()
    .select({ id: customerNotes.id, body: customerNotes.body, createdAt: customerNotes.createdAt, authorName: author.fullName })
    .from(customerNotes)
    .leftJoin(author, eq(author.id, customerNotes.authorId))
    .where(eq(customerNotes.customerId, customerId))
    .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id))
    .limit(200);
}
