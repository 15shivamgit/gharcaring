import { describe, expect, it } from "vitest";
import { bookingFilters, bookingQuery, queryHref } from "./booking-filters";

// AC-T02: one URL query drives the bookings table, its chips, saved views and the export.

describe("bookingQuery", () => {
  it("keeps the known keys as trimmed single strings and drops the rest", () => {
    expect(bookingQuery({ q: " GC2612 ", status: "pending", page: "3", evil: "x", city: ["Patna", "Gaya"], to: "" })).toEqual({ q: "GC2612", status: "pending" });
    expect(bookingQuery({ q: "x".repeat(201) })).toEqual({});
    expect(bookingQuery(null)).toEqual({});
    expect(bookingQuery("q=1")).toEqual({});
  });
});

describe("bookingFilters", () => {
  it("valid values pass, unknown enum values are ignored", () => {
    expect(
      bookingFilters(
        { q: "GC1", status: "assigned", city: "Patna", service: "c1", source: "phone", from: "2026-12-01", to: "2026-12-31", customer: "u1", sort: "amount", dir: "asc" },
        2,
      ),
    ).toEqual({
      q: "GC1",
      status: "assigned",
      city: "Patna",
      categoryId: "c1",
      source: "phone",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
      customerId: "u1",
      sort: "amount",
      dir: "asc",
      page: 2,
    });
    const loose = bookingFilters({ status: "lost", source: "fax", sort: "name", dir: "up" });
    expect(loose).toMatchObject({ status: undefined, source: undefined, sort: undefined, dir: undefined, page: 1 });
    expect(bookingFilters({ dir: "desc" }).dir).toBe("desc");
  });
});

describe("queryHref", () => {
  it("writes keys in a fixed order, applies changes and leaves out page 1", () => {
    const query = { status: "pending", q: "GC1" };
    expect(queryHref("/en/admin/bookings", query)).toBe("/en/admin/bookings?q=GC1&status=pending");
    expect(queryHref("/en/admin/bookings", query, { q: undefined, page: "2" })).toBe("/en/admin/bookings?status=pending&page=2");
    expect(queryHref("/en/admin/bookings", query, { page: "1" })).toBe("/en/admin/bookings?q=GC1&status=pending");
    expect(queryHref("/b", {})).toBe("/b");
  });
});
