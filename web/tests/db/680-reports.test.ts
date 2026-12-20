import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { analyticsEvents, bookingEvents, bookingOtps, bookings, funnelDaily, reportRollups, smsMessages } from "@/lib/db/schema";
import type { BookingSource, BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getFunnelReport, getOpsReport } from "@/lib/data/reports";
import { FUNNEL_REPORT, rollupFunnel, rollupFunnelDay } from "@/lib/services/reports";
import { parseReportFilters, type ReportFilters } from "@/lib/reports/filters";
import { todayIST } from "@/lib/utils/dates";
import { addDays } from "@/lib/bookings/slots";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T14 (FR-D-15, 09 §6.7): the funnel summary and the operations report, checked against numbers
// worked out by hand for a sample week (2020-03-02 … 03-08, IST) in a city and service of their own.

const db = requireDb();
const users: string[] = [];
const TAG = uuidv7().replace(/-/g, "").slice(-8);
const CITY = `Rptpur${TAG}`;
const OTHER_CITY = `Rptganj${TAG}`;
const SERVICE = `rpt-${TAG}`;
const ANON = `rpt${TAG}`; // + a letter and padding: anon ids are 16–40 characters
const WEEK = { from: "2020-03-02", to: "2020-03-08" };
const ist = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`);
const filters = (over: Partial<ReportFilters> = {}): ReportFilters => ({ ...parseReportFilters({}, new Date()), ...WEEK, ...over });

let acId: string;
let owner: Actor;
let cityStaff: Actor;
let contentEditor: Actor;
let customer: Actor;

async function event(anon: string, name: string, props: Record<string, string | number>, at: Date) {
  await db.insert(analyticsEvents).values({ anonId: `${ANON}${anon}`.padEnd(20, "x"), event: name, props, createdAt: at });
}

async function booking(o: {
  city: string;
  source: BookingSource;
  status: BookingStatus;
  createdAt: Date;
  slot?: TimeSlot;
  scheduledDate?: string;
  cancelledBy?: "customer" | "admin";
  reason?: string;
  cancelledAt?: Date;
  events?: { to: BookingStatus; at: Date }[];
}) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `R${id.replace(/-/g, "").slice(-12)}`,
    customerId: customer.userId,
    categoryId: acId,
    status: o.status,
    source: o.source,
    addressSnapshot: { label: "Home", line1: "Ward 1", area: "Bazar", landmark: null, city: o.city, pincode: "851101" },
    scheduledDate: o.scheduledDate ?? "2020-03-03",
    timeSlot: o.slot ?? "12_15",
    issueTags: [],
    inspectionFeePaise: 19900,
    totalDuePaise: 19900,
    createdBy: customer.userId,
    cancelledBy: o.cancelledBy ?? null,
    cancelReason: o.reason ?? null,
    cancelledAt: o.cancelledAt ?? null,
    flags: [],
    createdAt: o.createdAt,
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  for (const e of o.events ?? []) await db.insert(bookingEvents).values({ bookingId: id, actorType: "system", event: e.to, toStatus: e.to, createdAt: e.at });
  return id;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestStaff("super_admin");
  cityStaff = await createTestStaff("ops_manager", [CITY]);
  contentEditor = await createTestStaff("content_editor");
  customer = await createTestUser("customer");
  users.push(owner.userId, cityStaff.userId, contentEditor.userId, customer.userId);

  // Funnel, Tue 3 March (IST) unless said otherwise.
  const d1 = (hhmm: string) => ist("2020-03-03", hhmm);
  const s = { service: SERVICE, locale: "en" };
  // A: the whole way (city known from step 3).
  await event("a", "service_viewed", { ...s, source: "google" }, d1("10:00"));
  await event("a", "booking_step_viewed", { ...s, source: "google", step: 1 }, d1("10:01"));
  await event("a", "booking_step_viewed", { ...s, source: "google", step: 2 }, d1("10:02"));
  await event("a", "booking_step_viewed", { ...s, source: "google", step: 3, city: CITY }, d1("10:03"));
  await event("a", "booking_confirmed", { ...s, source: "google", step: 3, city: CITY }, d1("10:04"));
  // B: up to step 2, back and forth; and another service (not this one's).
  await event("b", "service_viewed", { ...s, source: "whatsapp" }, d1("11:00"));
  await event("b", "booking_step_viewed", { ...s, source: "whatsapp", step: 1 }, d1("11:01"));
  await event("b", "booking_step_viewed", { ...s, source: "whatsapp", step: 2 }, d1("11:02"));
  await event("b", "booking_step_viewed", { ...s, source: "whatsapp", step: 1 }, d1("11:03"));
  await event("b", "service_viewed", { service: `${SERVICE}-x`, locale: "en", source: "whatsapp" }, d1("11:04"));
  // C: straight into the wizard from a link.
  await event("c", "booking_step_viewed", { ...s, source: "direct", step: 1 }, d1("12:00"));
  // D: looked only, in Hindi.
  await event("d", "service_viewed", { service: SERVICE, locale: "hi", source: "google" }, d1("13:00"));
  // E: a step number out of range is clamped to 3.
  await event("e", "booking_step_viewed", { ...s, source: "direct", step: 9, city: CITY }, d1("14:00"));
  // F: 00:01 IST on the 3rd is still the 3rd (18:31 UTC on the 2nd).
  await event("f", "service_viewed", { ...s, source: "direct" }, new Date("2020-03-02T18:31:00Z"));
  // A again on Wednesday: a new visitor-day.
  await event("a", "service_viewed", { ...s, source: "google" }, ist("2020-03-04", "09:00"));
  // Outside the week (Mon 9th 00:00 IST).
  await event("g", "service_viewed", { ...s, source: "direct" }, ist("2020-03-09", "00:00"));

  // Operations.
  await booking({
    city: CITY,
    source: "app",
    status: "completed",
    createdAt: ist("2020-03-03", "10:00"),
    events: [
      { to: "assigned", at: ist("2020-03-03", "10:06") },
      { to: "arrived", at: ist("2020-03-03", "13:00") }, // slot 12–15: on time
    ],
  });
  await booking({ city: CITY, source: "phone", status: "cancelled", createdAt: ist("2020-03-03", "11:00"), cancelledBy: "customer", reason: "Changed my plans", cancelledAt: ist("2020-03-03", "12:00") });
  await booking({
    city: CITY,
    source: "app",
    status: "cancelled",
    createdAt: ist("2020-03-04", "09:00"),
    scheduledDate: "2020-03-04",
    cancelledBy: "admin",
    reason: "Duplicate booking",
    cancelledAt: ist("2020-03-04", "17:00"),
    events: [
      { to: "assigned", at: ist("2020-03-04", "09:10") },
      { to: "arrived", at: ist("2020-03-04", "16:00") }, // after 15:00: late
    ],
  });
  // Created before the week, first assigned inside it (1 440 minutes later).
  await booking({ city: CITY, source: "whatsapp", status: "completed", createdAt: ist("2020-03-01", "09:00"), events: [{ to: "assigned", at: ist("2020-03-02", "09:00") }] });
  // Another city.
  const other = await booking({ city: OTHER_CITY, source: "app", status: "pending", createdAt: ist("2020-03-05", "10:00") });

  const [first] = await db.select({ id: bookings.id }).from(bookings).where(and(eq(bookings.customerId, customer.userId), eq(bookings.status, "completed"), eq(bookings.source, "app")));
  const sms = (bookingId: string | null, status: "sent" | "failed", template: string) =>
    db.insert(smsMessages).values({ id: uuidv7(), userId: customer.userId, bookingId, template, status, createdAt: ist("2020-03-03", "10:05") });
  await sms(first!.id, "sent", "booking_confirmed");
  await sms(first!.id, "sent", "technician_assigned");
  await sms(first!.id, "failed", "technician_assigned");
  await sms(other, "sent", "booking_confirmed");
  await sms(null, "sent", "partner_welcome");

  const pin = (outcome: string, city = CITY) => event("p", "address_pin_set", { method: "search", outcome, city }, ist("2020-03-03", "10:00"));
  const fail = (outcome: string) => event("p", "maps_lookup_failed", { surface: "address_picker", outcome, city: CITY, query_length: 9 }, ist("2020-03-04", "10:00"));
  await pin("found");
  await pin("found");
  await pin("found");
  await pin("not_found");
  await pin("no_search");
  await pin("found", OTHER_CITY);
  await fail("error");
  await fail("no_results");
  await fail("no_results");

  for (const day of ["2020-03-02", "2020-03-03", "2020-03-04", "2020-03-09"]) await rollupFunnelDay(day);
});

afterAll(async () => {
  await db.delete(analyticsEvents).where(like(analyticsEvents.anonId, `${ANON}%`));
  await db.delete(funnelDaily).where(inArray(funnelDaily.service, [SERVICE, `${SERVICE}-x`]));
  await deleteTestUsers(users);
  await closeDb();
});

describe("funnel summary (funnel_daily)", () => {
  it("counts visitor-days per stage, cumulatively, on IST days", async () => {
    const r = await getFunnelReport(owner, filters({ service: SERVICE }));
    // Tue: A (4), B (2), C (1), D (0), E (3, clamped), F (0); Wed: A (0). G is outside the week.
    expect(r.totals).toEqual({ viewed: 7, step1: 4, step2: 3, step3: 2, confirmed: 1 });
    expect(r.byService).toEqual([{ key: SERVICE, viewed: 7, confirmed: 1, conversion: 14 }]);
    expect(r.bySource).toEqual([
      // A tie on visitors goes by name.
      { key: "direct", viewed: 3, confirmed: 0, conversion: 0 },
      { key: "google", viewed: 3, confirmed: 1, conversion: 33 },
      { key: "whatsapp", viewed: 1, confirmed: 0, conversion: 0 },
    ]);
    expect(r.byLocale).toEqual([
      { key: "en", viewed: 6, confirmed: 1, conversion: 17 },
      { key: "hi", viewed: 1, confirmed: 0, conversion: 0 },
    ]);
  });

  it("matches a plain SQL count of the raw events", async () => {
    // Manual check: distinct visitors that confirmed this service on Tuesday (IST).
    const [manual] = (await db.execute(sql`
      SELECT COUNT(DISTINCT anon_id) AS n FROM analytics_events
      WHERE event = 'booking_confirmed' AND JSON_UNQUOTE(JSON_EXTRACT(props, '$.service')) = ${SERVICE}
        AND created_at >= ${ist("2020-03-03", "00:00")} AND created_at < ${ist("2020-03-04", "00:00")}
    `)) as unknown as [{ n: number }[]];
    const tue = await getFunnelReport(owner, filters({ service: SERVICE, from: "2020-03-03", to: "2020-03-03" }));
    expect(tue.totals.confirmed).toBe(Number(manual[0]!.n));
    expect(tue.totals.viewed).toBe(6);
  });

  it("filters by language, source and city; city-scoped staff see only their cities", async () => {
    expect((await getFunnelReport(owner, filters({ service: SERVICE, locale: "hi" }))).totals.viewed).toBe(1);
    expect((await getFunnelReport(owner, filters({ service: SERVICE, source: "direct" }))).totals).toEqual({ viewed: 3, step1: 2, step2: 1, step3: 1, confirmed: 0 });
    // Only A (Tue) and E carry the city.
    const scoped = await getFunnelReport(cityStaff, filters({ service: SERVICE }));
    expect(scoped.totals).toEqual({ viewed: 2, step1: 2, step2: 2, step3: 2, confirmed: 1 });
    // A city outside the scope is ignored (still their scope).
    expect((await getFunnelReport(cityStaff, filters({ service: SERVICE, city: OTHER_CITY }))).totals.viewed).toBe(2);
    expect((await getFunnelReport(owner, filters({ service: SERVICE, city: CITY }))).totals.viewed).toBe(2);
  });

  it("rebuilding a day gives the same rows; reports when it was built", async () => {
    await rollupFunnelDay("2020-03-03");
    const again = await getFunnelReport(owner, filters({ service: SERVICE }));
    expect(again.totals.viewed).toBe(7);
    expect(again.updatedAt).toBeInstanceOf(Date);
    // 2, 3, 4 March built; 5–8 not (by this file).
    const partial = await getFunnelReport(owner, filters({ service: SERVICE, from: "2020-03-02", to: "2020-03-04" }));
    expect(partial.missingDays).toBe(0);
  });

  it("the cron builds today and yesterday every run", async () => {
    const now = new Date();
    const result = await rollupFunnel({ now });
    expect(result.days).toBeGreaterThanOrEqual(2);
    const marks = await db
      .select({ day: reportRollups.day, at: reportRollups.refreshedAt })
      .from(reportRollups)
      .where(and(eq(reportRollups.report, FUNNEL_REPORT), inArray(reportRollups.day, [todayIST(now), addDays(todayIST(now), -1)])));
    expect(marks).toHaveLength(2);
    for (const m of marks) expect(m.at.getTime()).toBe(now.getTime());
  });

  it("needs reports.view", async () => {
    const ops = await createTestStaff("field_agent");
    users.push(ops.userId);
    await expect(getFunnelReport(ops, filters())).rejects.toBeInstanceOf(AppError);
    // The content editor has it.
    expect((await getFunnelReport(contentEditor, filters({ service: SERVICE }))).totals.viewed).toBe(7);
  });
});

describe("operations report", () => {
  it("counts the week's bookings by status, source, day and service", async () => {
    const r = await getOpsReport(cityStaff, filters());
    expect(r.total).toBe(3);
    expect(r.byStatus).toEqual([
      { key: "cancelled", n: 2 },
      { key: "completed", n: 1 },
    ]);
    expect(r.bySource).toEqual([
      { key: "app", n: 2 },
      { key: "phone", n: 1 },
    ]);
    expect(r.byCity).toEqual([{ key: CITY, n: 3 }]);
    expect(r.byService.map((s) => [s.slug, s.n])).toEqual([["ac-repair", 3]]);
    expect(r.perDay).toHaveLength(7);
    expect(r.perDay.filter((d) => d.n > 0)).toEqual([
      { day: "2020-03-03", n: 2 },
      { day: "2020-03-04", n: 1 },
    ]);
  });

  it("assignment time, on-time arrival and cancellation reasons", async () => {
    const r = await getOpsReport(cityStaff, filters());
    // First assigned in the week: 6, 10 and 1 440 minutes → 485.33.
    expect(r.assign).toEqual({ avgMinutes: 485, n: 3 });
    expect(r.onTime).toEqual({ percent: 50, n: 2 });
    expect(r.cancellations.total).toBe(2);
    expect(r.cancellations.otherN).toBe(0);
    expect(r.cancellations.reasons).toEqual(
      expect.arrayContaining([
        { by: "customer", reason: "Changed my plans", n: 1 },
        { by: "admin", reason: "Duplicate booking", n: 1 },
      ]),
    );
  });

  it("SMS of their cities' bookings and maps failures per city and week", async () => {
    const r = await getOpsReport(cityStaff, filters());
    expect(r.sms.total).toBe(3);
    expect(r.sms.byStatus).toEqual([
      { key: "sent", n: 2 },
      { key: "failed", n: 1 },
    ]);
    expect(r.sms.byTemplate).toEqual([
      { key: "technician_assigned", n: 2 },
      { key: "booking_confirmed", n: 1 },
    ]);
    expect(r.maps).toEqual([
      { city: CITY, week: "2020-03-02", found: 3, notFound: 1, noResults: 2, errors: 1, searched: 4, notFoundPercent: 25, errorPercent: 25, red: true },
    ]);
  });

  it("filters by booking source and service; unscoped staff see every city", async () => {
    expect((await getOpsReport(cityStaff, filters({ bookingSource: "phone" }))).total).toBe(1);
    expect((await getOpsReport(cityStaff, filters({ service: "no-such-service" }))).total).toBe(0);
    const all = await getOpsReport(owner, filters({ city: OTHER_CITY }));
    expect(all.total).toBe(1);
    expect(all.maps.map((w) => [w.city, w.found, w.red])).toEqual([[OTHER_CITY, 1, false]]);
  });

  it("needs reports.view and booking.view", async () => {
    await expect(getOpsReport(contentEditor, filters())).rejects.toBeInstanceOf(AppError);
  });
});
