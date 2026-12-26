import { describe, expect, it } from "vitest";
import { countOpenReports, isOpenReport, openAt, type StaffChatMessage } from "./staff";

// P9-T13 (06 §19.5): which messages wait for staff, and where the Chat card's list opens.

const AT = "2026-12-27T05:00:00.000Z";
const m = (id: string, more: Partial<StaffChatMessage> = {}): StaffChatMessage => ({ id, side: "customer", name: "Sita", text: id, sentAt: AT, ...more });
const open = { at: AT, reason: "spam", checkedAt: null, checkedBy: null } as const;

describe("open reports", () => {
  it("reported, not checked, and still on the two sides' screens", () => {
    expect(isOpenReport(m("a"))).toBe(false);
    expect(isOpenReport(m("a", { report: open }))).toBe(true);
    expect(isOpenReport(m("a", { report: { ...open, checkedAt: AT, checkedBy: "Asha" } }))).toBe(false);
    expect(isOpenReport(m("a", { report: open, hidden: { at: AT, by: "Asha", reason: "Abuse" } }))).toBe(false);
    expect(isOpenReport(m("a", { report: open, deleted: true }))).toBe(false);
    expect(countOpenReports([m("a"), m("b", { report: open }), m("c", { report: open })])).toBe(2);
  });

  it("the list opens at the first open report, else at the newest message", () => {
    expect(openAt([m("a"), m("b", { report: open }), m("c", { report: open }), m("d")])).toBe("b");
    expect(openAt([m("a"), m("b")])).toBe("b");
    expect(openAt([])).toBeNull();
  });
});
