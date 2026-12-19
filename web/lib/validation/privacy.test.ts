import { describe, expect, it } from "vitest";
import { privacyOptionalNote, privacyRequestInput, privacyResolutionInput } from "./privacy";

// AC-T16 (09 §6.8): what a privacy request and its closing note may hold.

describe("privacy request input", () => {
  it("type and channel from the lists; details trimmed, optional, at most 1000", () => {
    expect(privacyRequestInput.parse({ type: "delete", channel: "phone", details: "  Called on Monday " })).toEqual({ type: "delete", channel: "phone", details: "Called on Monday" });
    expect(privacyRequestInput.parse({ type: "export", channel: "letter" })).toEqual({ type: "export", channel: "letter", details: "" });
    expect(privacyRequestInput.safeParse({ type: "erase", channel: "phone" }).success).toBe(false);
    expect(privacyRequestInput.safeParse({ type: "export", channel: "fax" }).success).toBe(false);
    expect(privacyRequestInput.safeParse({ type: "export", channel: "phone", details: "x".repeat(1001) }).success).toBe(false);
  });

  it("a resolution needs text; a note may be empty", () => {
    expect(privacyResolutionInput.safeParse("   ").success).toBe(false);
    expect(privacyResolutionInput.parse(" Name fixed ")).toBe("Name fixed");
    expect(privacyOptionalNote.parse(undefined)).toBe("");
    expect(privacyOptionalNote.safeParse("x".repeat(1001)).success).toBe(false);
  });
});
