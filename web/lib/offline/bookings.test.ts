import { beforeEach, describe, expect, it, vi } from "vitest";
import { readStartCodesRaw, saveStartCode } from "@/lib/booking/start-codes";
import {
  SAVED_BOOKINGS_MAX,
  SAVED_BOOKING_MAX_AGE_MS,
  clearSavedBookings,
  parseSavedBookings,
  readSavedBookingsRaw,
  rememberBookings,
  snapshotOf,
  type BookingSnapshot,
} from "./bookings";

// P6-T08 (ADR-031): the customer's bookings kept on the phone for the offline page.

const NOW = 1_800_000_000_000;
const DETAIL = { address: "Ward 12, Vishnupur, Begusarai 851101", mechanicName: "Raju Sharma", mechanicPhone: "+919876543210" };

function booking(id: string, over: Partial<BookingSnapshot> = {}): BookingSnapshot {
  return { id, code: `GC2612-000${id}`, nameEn: "AC Repair", nameHi: "एसी रिपेयर", status: "assigned", scheduledDate: "2026-12-07", timeSlot: "12_15", ...over };
}

const saved = () => parseSavedBookings(readSavedBookingsRaw(), NOW);
const ids = () => saved().map((b) => b.id);

beforeEach(() => localStorage.clear());

describe("snapshotOf", () => {
  it("takes what the offline page shows, with the detail when given", () => {
    const row = { id: "b1", code: "GC1", status: "pending" as const, scheduledDate: "2026-12-07", timeSlot: "09_12" as const, inspectionFeePaise: 19900, category: { id: "c", slug: "ac", nameEn: "AC", nameHi: "एसी", icon: "ac" } };
    expect(snapshotOf(row)).toEqual({ id: "b1", code: "GC1", nameEn: "AC", nameHi: "एसी", status: "pending", scheduledDate: "2026-12-07", timeSlot: "09_12" });
    expect(snapshotOf(row, DETAIL).detail).toEqual(DETAIL);
  });
});

describe("rememberBookings", () => {
  it("saves what a page shows, last saved first, and reads it back", () => {
    rememberBookings("u1", [booking("1")], { now: NOW - 10 });
    rememberBookings("u1", [booking("2", { detail: DETAIL })], { now: NOW });
    expect(saved()).toEqual([
      { ...booking("2"), detail: DETAIL, savedAt: NOW },
      { ...booking("1"), savedAt: NOW - 10 },
    ]);
  });

  it("a list item keeps the detail saved before; a new detail replaces it; a finished booking keeps none", () => {
    rememberBookings("u1", [booking("1", { detail: DETAIL })], { now: NOW - 3 });
    rememberBookings("u1", [booking("1", { status: "on_the_way" })], { now: NOW - 2 });
    expect(saved()[0]).toMatchObject({ status: "on_the_way", detail: DETAIL });
    rememberBookings("u1", [booking("1", { detail: { ...DETAIL, mechanicPhone: null } })], { now: NOW - 1 });
    expect(saved()[0]!.detail!.mechanicPhone).toBeNull();
    rememberBookings("u1", [booking("1", { status: "completed", detail: DETAIL })], { now: NOW });
    expect(saved()[0]).not.toHaveProperty("detail");
  });

  it("all active bookings shown: a saved active one not among them has ended and goes; finished ones stay", () => {
    rememberBookings("u1", [booking("1"), booking("2"), booking("3", { status: "cancelled" })], { now: NOW - 1 });
    rememberBookings("u1", [booking("2")], { complete: true, now: NOW });
    expect(ids()).toEqual(["2", "3"]);
    rememberBookings("u1", [], { complete: true, now: NOW });
    expect(ids()).toEqual(["3"]);
    rememberBookings("u1", [booking("4")], { now: NOW }); // not all of them: nothing dropped
    rememberBookings("u1", [], { now: NOW });
    expect(ids()).toEqual(["4", "3"]);
  });

  it("keeps the 20 saved last and forgets a booking after 30 days", () => {
    rememberBookings("u1", [booking("old")], { now: NOW - SAVED_BOOKING_MAX_AGE_MS });
    const many = Array.from({ length: SAVED_BOOKINGS_MAX + 2 }, (_, i) => booking(String(i)));
    rememberBookings("u1", many, { now: NOW });
    expect(ids()).toEqual(many.slice(0, SAVED_BOOKINGS_MAX).map((b) => b.id));
    expect(parseSavedBookings(readSavedBookingsRaw(), NOW + SAVED_BOOKING_MAX_AGE_MS)).toEqual([]);
  });

  it("another customer on the phone starts afresh, and their start codes go too", () => {
    saveStartCode({ bookingId: "1", bookingCode: "GC1", service: "AC Repair", code: "4821" });
    rememberBookings("u1", [booking("1")], { now: NOW });
    expect(readStartCodesRaw()).not.toBeNull();
    rememberBookings("u2", [booking("9")], { now: NOW });
    expect(ids()).toEqual(["9"]);
    expect(readStartCodesRaw()).toBeNull();
  });

  it("sign-out clears them", () => {
    rememberBookings("u1", [booking("1")], { now: NOW });
    clearSavedBookings();
    expect(readSavedBookingsRaw()).toBeNull();
  });
});

describe("parseSavedBookings", () => {
  it("nothing, broken or foreign values give nothing; invalid rows are skipped", () => {
    expect(parseSavedBookings(null)).toEqual([]);
    expect(parseSavedBookings("not json", NOW)).toEqual([]);
    expect(parseSavedBookings("null", NOW)).toEqual([]);
    expect(parseSavedBookings(JSON.stringify({ owner: 1, bookings: [] }), NOW)).toEqual([]);
    expect(parseSavedBookings(JSON.stringify({ owner: "u1", bookings: {} }), NOW)).toEqual([]);
    const good = { ...booking("1"), savedAt: NOW };
    const rows = [
      good,
      null,
      { ...good, id: 7 },
      { ...good, status: "lost" },
      { ...good, scheduledDate: "7 Dec" },
      { ...good, timeSlot: "morning" },
      { ...good, savedAt: "now" },
      { ...good, detail: null },
      { ...good, detail: { address: "A", mechanicName: 5, mechanicPhone: null } },
      { ...good, id: "2", detail: { address: "A", mechanicName: null, mechanicPhone: null } },
    ];
    expect(parseSavedBookings(JSON.stringify({ owner: "u1", bookings: rows }), NOW).map((b) => b.id)).toEqual(["1", "2"]);
  });

  it("reads the clock only when there is something to check", () => {
    const spy = vi.spyOn(Date, "now");
    expect(parseSavedBookings(null)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    rememberBookings("u1", [booking("1")], { now: NOW });
    spy.mockReturnValue(NOW + 1);
    expect(parseSavedBookings(readSavedBookingsRaw())).toHaveLength(1);
    spy.mockRestore();
  });
});

describe("storage that fails", () => {
  it("reading and writing errors are ignored", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(readSavedBookingsRaw()).toBeNull();
    expect(() => rememberBookings("u1", [booking("1")], { now: NOW })).not.toThrow();
    get.mockRestore();
    set.mockRestore();
  });
});
