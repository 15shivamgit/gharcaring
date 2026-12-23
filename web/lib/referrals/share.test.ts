import { describe, expect, it } from "vitest";
import { rewardState, whatsappShareHref } from "./share";

// P9-T02: the WhatsApp share link and a reward coupon's state.

describe("referral share", () => {
  it("wa.me without a number, the text encoded", () => {
    expect(whatsappShareHref("Code REFABC234 & ₹50: https://x.in/en")).toBe(
      "https://wa.me/?text=Code%20REFABC234%20%26%20%E2%82%B950%3A%20https%3A%2F%2Fx.in%2Fen",
    );
  });

  it("used beats expired; no last day never expires", () => {
    expect(rewardState({ used: true, validUntil: "2026-01-01" }, "2026-12-23")).toBe("used");
    expect(rewardState({ used: false, validUntil: "2026-12-22" }, "2026-12-23")).toBe("expired");
    expect(rewardState({ used: false, validUntil: "2026-12-23" }, "2026-12-23")).toBe("available");
    expect(rewardState({ used: false, validUntil: null }, "2026-12-23")).toBe("available");
  });
});
