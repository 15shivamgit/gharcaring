import { describe, expect, it } from "vitest";
import { chatMessageInput, chatPhotoInput, cleanChatText, parseAfter } from "./chat";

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
});
