import { describe, expect, it } from "vitest";
import { privacyDueAt, privacyDueSoonBefore, privacySla } from "./privacy";

// AC-T16 (09 §6.8): the privacy request SLA.

const NOW = new Date("2026-12-19T10:00:00Z");
const DAY = 24 * 60 * 60_000;
const at = (ms: number) => new Date(NOW.getTime() + ms);

describe("privacy request SLA", () => {
  it("is due 30 days after it came in", () => {
    expect(privacyDueAt(NOW)).toEqual(new Date("2027-01-18T10:00:00Z"));
    expect(privacyDueSoonBefore(NOW)).toEqual(new Date("2026-12-26T10:00:00Z"));
  });

  it("days left (amber from 7), overdue (red), closed", () => {
    expect(privacySla(at(30 * DAY), "open", NOW)).toEqual({ kind: "left", days: 30, tone: "ok" });
    expect(privacySla(at(7 * DAY + 1), "open", NOW)).toEqual({ kind: "left", days: 8, tone: "ok" });
    expect(privacySla(at(7 * DAY), "open", NOW)).toEqual({ kind: "left", days: 7, tone: "soon" });
    expect(privacySla(at(0), "open", NOW)).toEqual({ kind: "left", days: 0, tone: "soon" });
    expect(privacySla(at(-1), "open", NOW)).toEqual({ kind: "overdue", days: 1, tone: "late" });
    expect(privacySla(at(-2 * DAY - 5), "open", NOW)).toEqual({ kind: "overdue", days: 3, tone: "late" });
    expect(privacySla(at(-DAY), "done", NOW)).toEqual({ kind: "closed" });
    expect(privacySla(at(DAY), "rejected", NOW)).toEqual({ kind: "closed" });
  });
});
