import { describe, expect, it } from "vitest";
import { customerFilters, customerHref, customerQuery, tagLabel } from "./customer-filters";

// AC-T05: one URL query drives the customers table, its chips and saved views.

describe("customerQuery", () => {
  it("keeps the known keys as trimmed single strings and drops the rest", () => {
    expect(customerQuery({ q: " Ravi ", tag: "vip", page: "2", evil: "x", status: ["blocked"], sort: "" })).toEqual({ q: "Ravi", tag: "vip" });
    expect(customerQuery({ q: "x".repeat(201) })).toEqual({});
    expect(customerQuery(null)).toEqual({});
    expect(customerQuery("q=1")).toEqual({});
  });
});

describe("customerFilters", () => {
  it("valid values pass, unknown ones are ignored", () => {
    expect(customerFilters({ q: "4321", tag: "vip", status: "blocked", sort: "ltv", dir: "asc" }, 3)).toEqual({
      q: "4321",
      tag: "vip",
      status: "blocked",
      sort: "ltv",
      dir: "asc",
      page: 3,
    });
    expect(customerFilters({ status: "active", dir: "desc" })).toMatchObject({ status: "active", dir: "desc", page: 1 });
    expect(customerFilters({ status: "gone", sort: "name", dir: "up" })).toMatchObject({ status: undefined, sort: undefined, dir: undefined });
  });
});

describe("tagLabel", () => {
  it("translates built-ins and leaves custom tags alone", () => {
    const t = { tagLabels: { vip: "VIP" } };
    expect(tagLabel("vip", t)).toBe("VIP");
    expect(tagLabel("bulk-order", t)).toBe("bulk-order");
    expect(tagLabel("toString", t)).toBe("toString");
  });
});

describe("customerHref", () => {
  it("writes the keys in order, applies changes and leaves page 1 out", () => {
    const base = "/en/admin/customers";
    expect(customerHref(base, {})).toBe(base);
    expect(customerHref(base, { sort: "ltv", q: "Ravi" }, { page: "2" })).toBe(`${base}?q=Ravi&sort=ltv&page=2`);
    expect(customerHref(base, { q: "Ravi", tag: "vip" }, { tag: undefined, page: "1" })).toBe(`${base}?q=Ravi`);
  });
});
