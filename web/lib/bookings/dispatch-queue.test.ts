import { describe, expect, it } from "vitest";
import { lateSlotsToday, minutesLate, nearestMechanics, QUEUE_PICKS, slotKey, type QueueMechanic } from "./dispatch-queue";

// AC-T04 (09 §6.1): "Offer to…" picks and the at-risk slots.

const KM = 1 / 111.195; // degrees of latitude per km on the 6371 km sphere (lib/utils/geo)
const PIN = { lat: 25.4, lng: 86.1 };
const booking = { categoryId: "ac", scheduledDate: "2026-12-10", timeSlot: "09_12" as const, city: "Begusarai", ...PIN };

function m(id: string, over: Partial<QueueMechanic> & { km?: number | null } = {}): QueueMechanic {
  const { km = 1, ...rest } = over;
  return {
    id,
    name: id,
    baseCity: "Begusarai",
    inHouse: false,
    online: true,
    location: km === null ? null : { lat: PIN.lat + km * KM, lng: PIN.lng },
    locationFresh: true,
    hasLiveOffer: false,
    pausedUntil: null,
    skills: new Set(["ac"]),
    busy: new Set(),
    off: new Set(),
    ...rest,
  };
}

describe("nearestMechanics", () => {
  it("skilled and free only; online + fresh by distance, then the others by distance, then same city, then the rest", () => {
    const picks = nearestMechanics(booking, [
      m("no-location-other-city", { km: null, baseCity: "Patna" }),
      m("no-location-no-city", { km: null, baseCity: null }),
      m("no-location", { km: null }),
      m("offline-near", { km: 0.2, online: false }),
      m("stale-near", { km: 0.3, locationFresh: false }),
      m("online-far", { km: 4 }),
      m("online-near", { km: 1 }),
      m("no-skill", { km: 0.1, skills: new Set(["fridge"]) }),
      m("busy", { km: 0.1, busy: new Set([slotKey("2026-12-10", "09_12")]) }),
      // 2026-12-10 is a Thursday (4): off that morning (P9-T03); off on Friday morning doesn't matter.
      m("off-thursday-morning", { km: 0.1, off: new Set(["4:09_12"]) }),
      m("off-friday", { km: 0.5, off: new Set(["5:09_12"]), name: "zz" }),
    ], 10);
    expect(picks.map((p) => p.id)).toEqual(["off-friday", "online-near", "online-far", "offline-near", "stale-near", "no-location", "no-location-no-city", "no-location-other-city"]);
    expect(picks[1]).toEqual({ id: "online-near", name: "online-near", inHouse: false, online: true, distanceM: 1000, canOffer: true, pausedUntil: null });
    expect(picks.find((p) => p.id === "stale-near")).toMatchObject({ online: false, canOffer: false, distanceM: 300 });
    expect(picks.find((p) => p.id === "no-location")).toMatchObject({ distanceM: null, canOffer: false });
  });

  it("leaves out a technician kept apart from this customer by a block in the chat (P9-T14)", () => {
    const list = [m("blocked", { km: 0.1 }), m("free")];
    expect(nearestMechanics({ ...booking, apart: new Set(["blocked"]) }, list).map((p) => p.id)).toEqual(["free"]);
    expect(nearestMechanics({ ...booking, apart: undefined }, list).map((p) => p.id)).toEqual(["blocked", "free"]);
  });

  it("a different slot doesn't make them busy; ties go by name, then id; at most 5 by default", () => {
    const list = ["e", "d", "c", "b", "a", "f"].map((id) => m(id, { busy: new Set([slotKey("2026-12-10", "12_15")]) }));
    list.push(m("a2", { name: "a" }));
    const picks = nearestMechanics(booking, list);
    expect(picks).toHaveLength(QUEUE_PICKS);
    expect(picks.map((p) => p.id)).toEqual(["a", "a2", "b", "c", "d"]);
  });

  it("no pin: no distances and no offers; a live offer elsewhere or a pause blocks Offer; nameless sorts first", () => {
    const pinless = nearestMechanics({ ...booking, lat: null, lng: null }, [m("x"), m("y", { name: null, inHouse: true }), m("w", { name: null })]);
    expect(pinless).toEqual([
      { id: "w", name: null, inHouse: false, online: true, distanceM: null, canOffer: false, pausedUntil: null },
      { id: "y", name: null, inHouse: true, online: true, distanceM: null, canOffer: false, pausedUntil: null },
      { id: "x", name: "x", inHouse: false, online: true, distanceM: null, canOffer: false, pausedUntil: null },
    ]);
    expect(nearestMechanics(booking, [m("busy-offer", { hasLiveOffer: true })])[0]).toMatchObject({ canOffer: false, online: true });
    const until = new Date("2026-12-10T12:00:00Z");
    expect(nearestMechanics(booking, [m("paused", { pausedUntil: until })])[0]).toMatchObject({ canOffer: false, online: true, pausedUntil: until });
  });
});

describe("lateSlotsToday / minutesLate", () => {
  it("slots that started 30 min or more ago today (India time)", () => {
    // 09:29 IST: nothing yet; 09:30: the 9–12 slot; 15:45: three slots; 20:30: all.
    expect(lateSlotsToday(new Date("2026-12-10T03:59:00Z"))).toEqual({ today: "2026-12-10", slots: [] });
    expect(lateSlotsToday(new Date("2026-12-10T04:00:00Z")).slots).toEqual(["09_12"]);
    expect(lateSlotsToday(new Date("2026-12-10T10:15:00Z")).slots).toEqual(["09_12", "12_15", "15_18"]);
    expect(lateSlotsToday(new Date("2026-12-10T15:00:00Z")).slots).toEqual(["09_12", "12_15", "15_18", "18_20"]);
  });

  it("minutes since the slot started, never negative", () => {
    expect(minutesLate("2026-12-10", "09_12", new Date("2026-12-10T04:15:30Z"))).toBe(45);
    expect(minutesLate("2026-12-10", "09_12", new Date("2026-12-10T03:00:00Z"))).toBe(0);
  });
});
