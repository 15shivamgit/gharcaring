import { describe, expect, it } from "vitest";
import { groupByDay, incomingCount, lastStoredId, mergeMessages, pendingItem, setState, type ChatMessage, type ThreadItem } from "./thread";

// P9-T11 (06 §19.2): the chat panel's list — polled messages merged with the ones being sent.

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
    const waiting: ThreadItem[] = [m("a", "customer"), pendingItem("c1", "one", NOW), { ...pendingItem("c2", "two", NOW), state: "failed" }];
    const list = mergeMessages(waiting, [m("z", "me", NOW.toISOString(), "c1"), m("b", "customer")]);
    expect(list.map((x) => [x.id, x.state])).toEqual([
      ["a", undefined],
      ["b", undefined],
      ["z", undefined],
      ["c2", "failed"],
    ]);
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
