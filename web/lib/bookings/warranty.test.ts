import { describe, expect, it } from "vitest";
import { awaitingReview, chargesLabour, countsAsRevisit, preferOriginal, REVISIT_FLAG, revisitBlock, warrantyEndsAt } from "./warranty";
import { revisitRequestInput, revisitReviewInput } from "@/lib/validation/warranty";

// P8-T13 (FR-C-25, 06 §12): who may ask for a free re-visit, and the rules around it.

const DAY = 24 * 60 * 60_000;
const done = new Date("2026-12-01T10:00:00Z");
const repair = { status: "completed" as const, completedAt: done, approvedEstimatePaise: 120000, isWarrantyRevisit: false };
const at = (days: number) => new Date(done.getTime() + days * DAY);

describe("revisitBlock", () => {
  it("a repair inside the warranty, with no re-visit yet, may get one — up to the last moment", () => {
    expect(revisitBlock(repair, { exists: false, warrantyDays: 30, now: at(1) })).toBeNull();
    expect(revisitBlock(repair, { exists: false, warrantyDays: 30, now: at(30) })).toBeNull();
  });

  it("after the warranty days: window closed", () => {
    expect(revisitBlock(repair, { exists: false, warrantyDays: 30, now: new Date(at(30).getTime() + 1) })).toBe("window_closed");
    expect(revisitBlock({ ...repair, completedAt: null }, { exists: false, warrantyDays: 30, now: at(1) })).toBe("window_closed");
  });

  it("only one re-visit per repair", () => {
    expect(revisitBlock(repair, { exists: true, warrantyDays: 30, now: at(1) })).toBe("exists");
  });

  it("only repairs: completed with an approved estimate", () => {
    expect(revisitBlock({ ...repair, approvedEstimatePaise: null }, { exists: false, warrantyDays: 30, now: at(1) })).toBe("not_repaired");
    expect(revisitBlock({ ...repair, status: "in_repair" }, { exists: false, warrantyDays: 30, now: at(1) })).toBe("not_repaired");
    expect(revisitBlock({ ...repair, status: "cancelled" }, { exists: false, warrantyDays: 30, now: at(1) })).toBe("not_repaired");
  });

  it("a re-visit has no re-visit of its own; 0 warranty days turns them off", () => {
    expect(revisitBlock({ ...repair, isWarrantyRevisit: true }, { exists: false, warrantyDays: 30, now: at(1) })).toBe("is_revisit");
    expect(revisitBlock(repair, { exists: false, warrantyDays: 0, now: at(1) })).toBe("off");
  });

  it("uses the current time by default", () => {
    expect(revisitBlock({ ...repair, completedAt: new Date() }, { exists: false, warrantyDays: 30 })).toBeNull();
  });
});

describe("warrantyEndsAt", () => {
  it("completed + warranty days; none without a completion or with 0 days", () => {
    expect(warrantyEndsAt(repair, 30)).toEqual(at(30));
    expect(warrantyEndsAt({ completedAt: null }, 30)).toBeNull();
    expect(warrantyEndsAt(repair, 0)).toBeNull();
  });
});

describe("countsAsRevisit", () => {
  it("every earlier re-visit counts, except one the customer withdrew before anyone was assigned", () => {
    expect(countsAsRevisit({ status: "pending", cancelledBy: null, mechanicId: null })).toBe(true);
    expect(countsAsRevisit({ status: "completed", cancelledBy: null, mechanicId: "m1" })).toBe(true);
    expect(countsAsRevisit({ status: "cancelled", cancelledBy: "admin", mechanicId: null })).toBe(true); // rejected
    expect(countsAsRevisit({ status: "cancelled", cancelledBy: "customer", mechanicId: "m1" })).toBe(true);
    expect(countsAsRevisit({ status: "cancelled", cancelledBy: "customer", mechanicId: null })).toBe(false);
  });
});

describe("awaitingReview / chargesLabour / preferOriginal", () => {
  it("waiting = the review flag is set", () => {
    expect(awaitingReview({ flags: [REVISIT_FLAG, "location_unconfirmed"] })).toBe(true);
    expect(awaitingReview({ flags: ["location_unconfirmed"] })).toBe(false);
  });

  it("labour must stay ₹0; parts may cost money", () => {
    expect(chargesLabour([{ kind: "part", amount_paise: 50000 }, { kind: "labour", amount_paise: 0 }])).toBe(false);
    expect(chargesLabour([{ kind: "labour", amount_paise: 100 }])).toBe(true);
  });

  it("the original technician first when they are a candidate, else the best", () => {
    const list = [{ mechanicId: "best" }, { mechanicId: "orig" }];
    expect(preferOriginal(list, "orig")).toEqual({ mechanicId: "orig" });
    expect(preferOriginal(list, "gone")).toEqual({ mechanicId: "best" });
    expect(preferOriginal(list, null)).toEqual({ mechanicId: "best" });
    expect(preferOriginal([], "orig")).toBeUndefined();
  });
});

describe("re-visit inputs", () => {
  it("the request: a 10–500 character note, a date and a slot", () => {
    const ok = { issueNote: "  Not cooling again  ", scheduledDate: "2026-12-21", timeSlot: "12_15" };
    expect(revisitRequestInput.parse(ok).issueNote).toBe("Not cooling again");
    expect(revisitRequestInput.safeParse({ ...ok, issueNote: "short" }).success).toBe(false);
    expect(revisitRequestInput.safeParse({ ...ok, issueNote: "x".repeat(501) }).success).toBe(false);
    expect(revisitRequestInput.safeParse({ ...ok, scheduledDate: "21-12-2026" }).success).toBe(false);
    expect(revisitRequestInput.safeParse({ ...ok, timeSlot: "06_09" }).success).toBe(false);
    expect(revisitRequestInput.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it("the review: approve needs nothing, reject needs a reason", () => {
    expect(revisitReviewInput.safeParse({ approve: true, reason: null }).success).toBe(true);
    expect(revisitReviewInput.parse({ approve: false, reason: "  Different fault  " })).toEqual({ approve: false, reason: "Different fault" });
    expect(revisitReviewInput.safeParse({ approve: false, reason: "no" }).success).toBe(false);
    expect(revisitReviewInput.safeParse({ approve: "yes" }).success).toBe(false);
  });
});
