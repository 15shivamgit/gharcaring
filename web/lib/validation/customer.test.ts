import { describe, expect, it } from "vitest";
import { blockReasonInput, customerNoteInput, customerTagsInput, MAX_TAGS, normaliseTag, tagsOf } from "./customer";

// AC-T05 (09 §6.2): tag, note and block-reason rules.

describe("normaliseTag", () => {
  it("lowercases, joins words with -, cuts at 24; refuses other characters", () => {
    expect(normaliseTag(" Bulk Order ")).toBe("bulk-order");
    expect(normaliseTag("VIP")).toBe("vip");
    expect(normaliseTag("x".repeat(30))).toBe("x".repeat(24));
    expect(normaliseTag("   ")).toBeNull();
    expect(normaliseTag("काम")).toBeNull();
    expect(normaliseTag("a,b")).toBeNull();
  });
});

describe("customerTagsInput", () => {
  it("valid tags, duplicates dropped; at most 10", () => {
    expect(customerTagsInput.parse(["vip", "vip", "frequent_canceller"])).toEqual(["vip", "frequent_canceller"]);
    expect(customerTagsInput.safeParse(["Bad Tag"]).success).toBe(false);
    expect(customerTagsInput.safeParse(Array.from({ length: MAX_TAGS + 1 }, (_, i) => `t${i}`)).success).toBe(false);
  });
});

describe("notes and reasons", () => {
  it("note: 1–1000 after trimming; reason: 5–500", () => {
    expect(customerNoteInput.parse("  Called back  ")).toBe("Called back");
    expect(customerNoteInput.safeParse("   ").success).toBe(false);
    expect(customerNoteInput.safeParse("x".repeat(1001)).success).toBe(false);
    expect(blockReasonInput.safeParse("abcd").success).toBe(false);
    expect(blockReasonInput.parse(" Abusive calls ")).toBe("Abusive calls");
  });
});

describe("tagsOf", () => {
  it("null or junk → []; keeps strings", () => {
    expect(tagsOf(null)).toEqual([]);
    expect(tagsOf(["vip", 3])).toEqual(["vip"]);
  });
});
