import { describe, expect, it } from "vitest";
import { leadFilters, LEAD_QUERY_KEYS, pickQuery, queryHref, subscriberFilters, SUBSCRIBER_QUERY_KEYS } from "./lead-filters";

// AC-T23 (09 §6.7b): the Leads / Subscribers URL ↔ filters.

const UUID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";

describe("pickQuery", () => {
  it("keeps known keys as trimmed single strings and drops the rest", () => {
    expect(pickQuery(LEAD_QUERY_KEYS, { q: "  ravi ", type: ["a", "b"], status: "", due: "1", page: "2", x: "y", sort: "z".repeat(201) })).toEqual({ q: "ravi", due: "1" });
    expect(pickQuery(SUBSCRIBER_QUERY_KEYS, null)).toEqual({});
  });
});

describe("leadFilters", () => {
  it("reads every known value", () => {
    expect(leadFilters({ q: "98", type: "callback", status: "follow_up", assignee: UUID, due: "1", sort: "follow_up", dir: "asc" }, 3)).toEqual({
      q: "98",
      type: "callback",
      status: "follow_up",
      assignee: UUID,
      due: true,
      sort: "follow_up",
      dir: "asc",
      page: 3,
    });
    expect(leadFilters({ status: "open", assignee: "me", dir: "desc" })).toMatchObject({ status: "open", assignee: "me", dir: "desc", page: 1 });
    expect(leadFilters({ assignee: "none" }).assignee).toBe("none");
  });

  it("ignores unknown values", () => {
    expect(leadFilters({ type: "spam", status: "lost", assignee: "bob", due: "yes", sort: "name", dir: "up" })).toEqual({
      q: undefined,
      type: undefined,
      status: undefined,
      assignee: undefined,
      due: undefined,
      sort: undefined,
      dir: undefined,
      page: 1,
    });
  });
});

describe("subscriberFilters", () => {
  it("reads the channel and status; drops unknown ones", () => {
    expect(subscriberFilters({ q: "4321", channel: "whatsapp", status: "unsubscribed" }, 2)).toEqual({ q: "4321", channel: "whatsapp", status: "unsubscribed", page: 2 });
    expect(subscriberFilters({ channel: "fax", status: "gone" })).toEqual({ q: undefined, channel: undefined, status: undefined, page: 1 });
  });
});

describe("queryHref", () => {
  it("writes the keys in order, applies changes and leaves page 1 out", () => {
    const query = { status: "open", q: "ravi" };
    expect(queryHref(LEAD_QUERY_KEYS, "/en/admin/leads", query)).toBe("/en/admin/leads?q=ravi&status=open");
    expect(queryHref(LEAD_QUERY_KEYS, "/en/admin/leads", query, { q: undefined, page: "2" })).toBe("/en/admin/leads?status=open&page=2");
    expect(queryHref(LEAD_QUERY_KEYS, "/en/admin/leads", {}, { page: "1" })).toBe("/en/admin/leads");
  });
});
