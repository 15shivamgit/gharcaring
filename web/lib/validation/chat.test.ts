import { describe, expect, it } from "vitest";
import { chatBlockInput, chatHideReason, chatMessageInput, chatPhotoInput, chatReportInput, cleanChatText, parseAfter, parseSince } from "./chat";

// P9-T11 (06 §19.1): a chat message is plain text, 1–1000 characters, with the browser's uuid.

const ID = "0193A5E2-7C4B-7D3E-9F00-123456789ABC";

describe("chat input", () => {
  it("cleans the text: \\r\\n → \\n, control characters out, trimmed; tabs and line breaks stay", () => {
    expect(cleanChatText("  Hi\r\nthere\rnow\u0007\t!  ")).toBe("Hi\nthere\nnow\t!");
  });

  it("accepts 1–1000 characters and a uuid (lower-cased)", () => {
    expect(chatMessageInput.parse({ text: " ok ", clientId: ID })).toEqual({ text: "ok", clientId: ID.toLowerCase() });
    expect(chatMessageInput.safeParse({ text: "x".repeat(1000), clientId: ID }).success).toBe(true);
  });

  it("refuses empty, too long, and a bad client id", () => {
    expect(chatMessageInput.safeParse({ text: " \n\u0000 ", clientId: ID }).error?.issues[0]?.message).toBe("empty");
    expect(chatMessageInput.safeParse({ text: "x".repeat(1001), clientId: ID }).error?.issues[0]?.message).toBe("tooLong");
    expect(chatMessageInput.safeParse({ text: "hi", clientId: "abc" }).success).toBe(false);
    expect(chatMessageInput.safeParse({ text: 5, clientId: ID }).success).toBe(false);
  });

  it("a photo's words are optional (P9-T12), still at most 1000 and cleaned", () => {
    expect(chatPhotoInput.parse({ text: "  \n ", clientId: ID })).toEqual({ text: "", clientId: ID.toLowerCase() });
    expect(chatPhotoInput.parse({ text: " Model plate\r\n", clientId: ID }).text).toBe("Model plate");
    expect(chatPhotoInput.safeParse({ text: "x".repeat(1001), clientId: ID }).error?.issues[0]?.message).toBe("tooLong");
    expect(chatPhotoInput.safeParse({ text: "", clientId: "abc" }).success).toBe(false);
  });

  it("`after` is a message id or nothing", () => {
    expect(parseAfter(ID)).toBe(ID.toLowerCase());
    expect(parseAfter("x' OR 1=1")).toBeNull();
    expect(parseAfter("")).toBeNull();
    expect(parseAfter(null)).toBeNull();
  });

  it("`since` is a time in ms or nothing (P9-T13)", () => {
    expect(parseSince("0")).toBe(0);
    expect(parseSince("1798365600000")).toBe(1_798_365_600_000);
    for (const bad of [null, "", "-1", "1.5", "1e9", "12a", "1234567890123456"]) expect(parseSince(bad)).toBeNull();
  });

  it("a report names a message and one of the four reasons (P9-T13)", () => {
    expect(chatReportInput.parse({ messageId: ID, reason: "pay_outside" })).toEqual({ messageId: ID.toLowerCase(), reason: "pay_outside" });
    expect(chatReportInput.safeParse({ messageId: ID, reason: "boring" }).success).toBe(false);
    expect(chatReportInput.safeParse({ messageId: "abc", reason: "spam" }).success).toBe(false);
  });

  it("a block says yes or no, and which assignment the page shows (P9-T14)", () => {
    expect(chatBlockInput.parse({ blocked: true, assignedAt: 1_798_365_600_000 })).toEqual({ blocked: true, assignedAt: 1_798_365_600_000 });
    expect(chatBlockInput.parse({ blocked: false, assignedAt: null })).toEqual({ blocked: false, assignedAt: null });
    for (const bad of [{ blocked: "yes", assignedAt: null }, { blocked: true }, { blocked: true, assignedAt: 1.5 }, { blocked: true, assignedAt: "1" }, null]) expect(chatBlockInput.safeParse(bad).success).toBe(false);
  });

  it("staff hide a message with a reason of 5–200 characters once trimmed (P9-T13)", () => {
    expect(chatHideReason.parse("  Abuse \r\n")).toBe("Abuse");
    expect(chatHideReason.safeParse("x".repeat(200)).success).toBe(true);
    for (const bad of ["rude", "  bad   ", "x".repeat(201), 12345, null]) expect(chatHideReason.safeParse(bad).success).toBe(false);
  });
});
