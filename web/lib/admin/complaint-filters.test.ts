import { describe, expect, it } from "vitest";
import { complaintFilters } from "./complaint-filters";

const id = "0190f3a2-1b2c-7d3e-8f40-123456789abc";

describe("complaint filters", () => {
  it("default to the active complaints; all shows every status", () => {
    expect(complaintFilters({})).toEqual({ status: "active", category: undefined, mine: undefined, customerId: undefined, mechanicId: undefined, page: 1 });
    expect(complaintFilters({ status: "all" }).status).toBeUndefined();
    expect(complaintFilters({ status: "resolved" }, 3)).toMatchObject({ status: "resolved", page: 3 });
    expect(complaintFilters({ status: "closed" }).status).toBe("active");
  });

  it("keep only known categories, mine=1 and real ids", () => {
    expect(complaintFilters({ category: "damage", mine: "1", customer: id, mechanic: id })).toMatchObject({ category: "damage", mine: true, customerId: id, mechanicId: id });
    expect(complaintFilters({ category: "late", mine: "yes", customer: "x", mechanic: "1 OR 1" })).toMatchObject({ category: undefined, mine: undefined, customerId: undefined, mechanicId: undefined });
  });
});
