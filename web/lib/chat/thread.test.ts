import { describe, expect, it } from "vitest";
import { groupByDay, incomingCount, lastStoredId, mergeMessages, pendingItem, photoView, setState, type ChatMessage, type ThreadItem } from "./thread";

// P9-T11 (06 §19.2): the chat panel's list — polled messages merged with the ones being sent;
// P9-T12 (06 §19.4): photos, shown from the phone's copy while the panel has it.

const m = (id: string, from: ChatMessage["from"], sentAt = "2026-12-26T05:00:00.000Z", clientId?: string): ChatMessage => ({ id, from, text: id, sentAt, ...(clientId ? { clientId } : {}) });
const WORDS = { today: "Today", yesterday: "Yesterday" };
const NOW = new Date("2026-12-26T10:00:00Z"); // 3:30 pm IST

describe("mergeMessages", () => {
  it("adds each stored message once, in id order", () => {
    const list = mergeMessages([], [m("b", "customer"), m("a", "me")]);
    expect(list.map((x) => x.id)).toEqual(["a", "b"]);
    expect(mergeMessages(list, [m("b", "customer"), m("c", "technician")]).map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(mergeMessages([m("a", "me"), m("a2", "me")], [m("a", "me")]).map((x) => x.id)).toEqual(["a", "a2"]);
  });

  it("a stored copy replaces its Sending… bubble; other waiting bubbles stay at the end", () => {
    const waiting: ThreadItem[] = [m("a", "customer"), pendingItem("c1", "one", { now: NOW }), { ...pendingItem("c2", "two", { now: NOW }), state: "failed" }];
    const list = mergeMessages(waiting, [m("z", "me", NOW.toISOString(), "c1"), m("b", "customer")]);
    expect(list.map((x) => [x.id, x.state])).toEqual([
      ["a", undefined],
      ["b", undefined],
      ["z", undefined],
      ["c2", "failed"],
    ]);
  });

  it("the stored copy of my photo keeps the phone's copy (no second download); theirs and text don't get one", () => {
    const local = { url: "blob:1", width: 1200, height: 1600 };
    const photo = { id: "f1", width: 1200, height: 1600 };
    const sending = pendingItem("c1", "", { now: NOW, local });
    expect(sending).toMatchObject({ id: "c1", text: "", state: "sending", local });
    const stored = mergeMessages([sending], [{ ...m("z", "me", NOW.toISOString(), "c1"), photo }]);
    expect(stored).toEqual([{ ...m("z", "me", NOW.toISOString(), "c1"), photo, local }]);
    // A poll answering it again still keeps it.
    expect(mergeMessages(stored, [{ ...m("z", "me", NOW.toISOString(), "c1"), photo }])[0]!.local).toEqual(local);
    expect(mergeMessages(stored, [{ ...m("y", "customer"), photo: { id: "f2", width: 10, height: 20 } }]).map((x) => x.local)).toEqual([undefined, local]);
    expect(pendingItem("c2", "hi")).not.toHaveProperty("local");
  });

  it("photoView: the phone's copy first, else the stored file, else none", () => {
    const photo = { id: "f1", width: 1200, height: 900 };
    expect(photoView({ ...m("a", "me"), photo, local: { url: "blob:1", width: 1200, height: 900 } })).toEqual({ src: "blob:1", width: 1200, height: 900 });
    expect(photoView({ ...m("a", "customer"), photo })).toEqual({ src: "/api/files/f1", width: 1200, height: 900 });
    expect(photoView(m("a", "customer"))).toBeNull();
  });

  it("lastStoredId skips waiting bubbles", () => {
    expect(lastStoredId([])).toBeNull();
    expect(lastStoredId([pendingItem("c1", "x")])).toBeNull();
    expect(lastStoredId([m("a", "me"), m("b", "customer"), pendingItem("c1", "x")])).toBe("b");
  });

  it("setState changes only that waiting bubble", () => {
    const list: ThreadItem[] = [m("c1", "me", NOW.toISOString(), "c1"), pendingItem("c1", "x"), pendingItem("c2", "y")];
    expect(setState(list, "c1", "failed").map((x) => x.state)).toEqual([undefined, "failed", "sending"]);
  });

  it("incomingCount counts the other side only", () => {
    expect(incomingCount([m("a", "me"), m("b", "customer"), m("c", "technician")])).toBe(2);
  });
});

describe("groupByDay", () => {
  it("one line per India day: Today, Yesterday, else the date", () => {
    const groups = groupByDay(
      [
        m("a", "me", "2026-12-23T20:00:00.000Z"), // 24 Dec 1:30 am IST
        m("b", "customer", "2026-12-25T10:00:00.000Z"),
        m("c", "me", "2026-12-25T19:00:00.000Z"), // 26 Dec 12:30 am IST
        m("d", "customer", "2026-12-26T09:00:00.000Z"),
      ],
      "en",
      WORDS,
      NOW,
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i.id)])).toEqual([
      ["Thu, 24 Dec", ["a"]],
      ["Yesterday", ["b"]],
      ["Today", ["c", "d"]],
    ]);
    expect(groupByDay([], "hi", WORDS)).toEqual([]);
  });

  it("uses the current time by default", () => {
    expect(groupByDay([pendingItem("c1", "x")], "en", WORDS)[0]!.label).toBe("Today");
  });
});
