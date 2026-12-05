import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookingStatus } from "@/lib/db/schema/enums";
import {
  acceptFix,
  createJourneySender,
  dueSend,
  INITIAL_SENDER_STATE,
  outcomeOf,
  toFix,
  toPayload,
  type Fix,
  type JourneyPayload,
  type PositionLike,
  type SendOutcome,
  type SenderState,
} from "./sender";

// P5-T02: the live-location sender rules (07-module-live-tracking §3) — pure functions, then the
// timer driver with fake timers and made-up GPS tracks around Begusarai.

const T0 = Date.UTC(2026, 11, 5, 4, 30); // 10:00 IST
const HOME = { lat: 25.4182, lng: 86.1272 };
const M_PER_DEG_LAT = 111_195; // haversine, R = 6371 km

const fix = (over: Partial<Fix> = {}): Fix => ({ ...HOME, heading: 0, speed: 8, accuracy: 10, at: T0, ...over });
const north = (metres: number) => HOME.lat + metres / M_PER_DEG_LAT;
const position = (lat: number, over: Partial<PositionLike["coords"]> = {}, at = Date.now()): PositionLike => ({
  coords: { latitude: lat, longitude: HOME.lng, accuracy: 10, heading: 0, speed: 8, ...over },
  timestamp: at,
});
const state = (over: Partial<SenderState>): SenderState => ({ ...INITIAL_SENDER_STATE, ...over });
const answered = (status: BookingStatus): SendOutcome => ({ kind: "answered", status });

describe("toFix", () => {
  it("keeps a usable position; heading and speed only when known and sane", () => {
    expect(toFix(position(25.4, {}, T0))).toEqual({ lat: 25.4, lng: HOME.lng, heading: 0, speed: 8, accuracy: 10, at: T0 });
    // Standing still: the browser gives null or NaN.
    expect(toFix(position(25.4, { heading: null, speed: Number.NaN, accuracy: null }, T0))).toMatchObject({ heading: null, speed: null, accuracy: null });
    expect(toFix(position(25.4, { heading: Number.NaN, speed: null, accuracy: Number.NaN }, T0))).toMatchObject({ heading: null, speed: null, accuracy: null });
    expect(toFix(position(25.4, { speed: -1 }))!.speed).toBeNull();
    expect(toFix(position(25.4, { speed: 101 }))!.speed).toBeNull(); // 364 km/h: a glitch
    expect(toFix(position(25.4, { speed: 100 }))!.speed).toBe(100);
  });

  it("no position → null", () => {
    expect(toFix(position(Number.NaN))).toBeNull();
    expect(toFix({ ...position(25.4), coords: { ...position(25.4).coords, longitude: Number.POSITIVE_INFINITY } })).toBeNull();
  });
});

describe("acceptFix", () => {
  it("drops a fix less accurate than 100 m; keeps 100 m and an unknown accuracy", () => {
    expect(acceptFix(INITIAL_SENDER_STATE, fix({ accuracy: 101 }))).toBe(INITIAL_SENDER_STATE);
    expect(acceptFix(INITIAL_SENDER_STATE, fix({ accuracy: 100 })).latest).toEqual(fix({ accuracy: 100 }));
    expect(acceptFix(INITIAL_SENDER_STATE, fix({ accuracy: null })).latest).toEqual(fix({ accuracy: null }));
  });
});

describe("dueSend", () => {
  const s = (seconds: number) => T0 + seconds * 1000;

  it("nothing without a fix, or with one older than 2 min", () => {
    expect(dueSend(INITIAL_SENDER_STATE, s(0))).toBeNull();
    expect(dueSend(state({ latest: fix() }), s(120))).toEqual({ fix: fix(), reason: "first" });
    expect(dueSend(state({ latest: fix() }), s(120.001))).toBeNull();
  });

  it("the first good fix at once; never within 5 s of the last try", () => {
    expect(dueSend(state({ latest: fix() }), s(0))).toEqual({ fix: fix(), reason: "first" });
    expect(dueSend(state({ latest: fix(), lastTryAt: s(0) }), s(4.999))).toBeNull(); // the first try failed
    expect(dueSend(state({ latest: fix(), lastTryAt: s(0) }), s(5))).toEqual({ fix: fix(), reason: "first" });
  });

  it("moving: every 10 s once it has moved 10 m; otherwise a heartbeat every 30 s", () => {
    const sent = { fix: fix(), at: s(0) };
    const moved = fix({ lat: north(10.5), at: s(9) });
    const jitter = fix({ lat: north(9), at: s(29) });
    expect(dueSend(state({ latest: moved, lastSent: sent, lastTryAt: s(0) }), s(9.999))).toBeNull();
    expect(dueSend(state({ latest: moved, lastSent: sent, lastTryAt: s(0) }), s(10))).toEqual({ fix: moved, reason: "moved" });
    expect(dueSend(state({ latest: jitter, lastSent: sent, lastTryAt: s(0) }), s(29.999))).toBeNull();
    expect(dueSend(state({ latest: jitter, lastSent: sent, lastTryAt: s(0) }), s(30))).toEqual({ fix: jitter, reason: "heartbeat" });
  });
});

describe("toPayload", () => {
  it("rounds coordinates to ~1 m, heading to whole degrees 0–359, speed to 0.1 m/s, accuracy to metres", () => {
    expect(toPayload(fix({ lat: 25.4182349, lng: 86.1272351, heading: 359.6, speed: 5.26, accuracy: 12.4 }))).toEqual({
      lat: 25.41823,
      lng: 86.12724,
      heading: 0,
      speed: 5.3,
      accuracy: 12,
    });
    expect(toPayload(fix({ heading: -10 })).heading).toBe(350);
    expect(toPayload(fix({ heading: null, speed: null, accuracy: null }))).toEqual({ lat: HOME.lat, lng: HOME.lng, heading: null, speed: null, accuracy: null });
  });
});

describe("outcomeOf", () => {
  it("200 with a status → answered (also when the server skipped the point)", () => {
    expect(outcomeOf(200, { saved: true, status: "on_the_way" })).toEqual(answered("on_the_way"));
    expect(outcomeOf(200, { saved: false, status: "inspecting" })).toEqual(answered("inspecting"));
  });

  it("signed out or not their job → refused; anything else → failed", () => {
    for (const code of [401, 403, 404]) expect(outcomeOf(code, { error: "NOT_FOUND" })).toEqual({ kind: "refused" });
    for (const [code, body] of [
      [400, { error: "VALIDATION" }],
      [429, { error: "RATE_LIMITED" }],
      [500, { status: "on_the_way" }],
      [200, null],
      [200, "ok"],
      [200, {}],
      [200, { status: 7 }],
      [200, { status: "teleported" }],
    ] as const) {
      expect(outcomeOf(code, body)).toEqual({ kind: "failed" });
    }
  });
});

describe("createJourneySender (fake timers, made-up GPS tracks)", () => {
  let sends: { t: number; payload: JourneyPayload }[];
  let reply: (payload: JourneyPayload) => Promise<SendOutcome>;
  const onStop = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    sends = [];
    reply = async () => answered("on_the_way");
    onStop.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  const start = () =>
    createJourneySender({
      post: (payload) => {
        sends.push({ t: (Date.now() - T0) / 1000, payload });
        return reply(payload);
      },
      onStop,
    });

  /** Feeds one GPS position a second (or none, when `at` returns null) for `seconds`. */
  async function drive(sender: ReturnType<typeof start>, seconds: number, at: (t: number) => PositionLike | null) {
    for (let i = 0; i < seconds; i++) {
      const p = at((Date.now() - T0) / 1000);
      if (p) sender.push(p);
      await vi.advanceTimersByTimeAsync(1000);
    }
  }

  it("riding at 8 m/s: the first fix at once, then one every 10 s, each the latest", async () => {
    const sender = start();
    await drive(sender, 60, (t) => position(north(8 * t)));
    expect(sends.map((s) => s.t)).toEqual([1, 11, 21, 31, 41, 51]);
    // Each send carries the newest fix (pushed one second earlier).
    expect(sends.map((s) => s.payload.lat)).toEqual([0, 10, 20, 30, 40, 50].map((t) => Math.round(north(8 * t) * 1e5) / 1e5));
    expect(sender.running).toBe(true);
    sender.stop();
  });

  it("standing still with a little GPS jitter: a heartbeat every 30 s", async () => {
    const sender = start();
    await drive(sender, 95, (t) => position(north((t % 3) * 3), { speed: 0, heading: null }));
    expect(sends.map((s) => s.t)).toEqual([1, 31, 61, 91]);
    expect(sends[1]!.payload).toMatchObject({ speed: 0, heading: null });
    sender.stop();
  });

  it("GPS lost: the last fix is repeated until it is 2 min old, then nothing until a new one", async () => {
    const sender = start();
    await drive(sender, 200, (t) => (t === 0 ? position(north(0)) : null));
    expect(sends.map((s) => s.t)).toEqual([1, 31, 61, 91]);
    await drive(sender, 3, (t) => (t === 200 ? position(north(500)) : null));
    expect(sends.map((s) => s.t)).toEqual([1, 31, 61, 91, 201]);
    sender.stop();
  });

  it("fixes worse than 100 m are never sent; unusable positions are ignored", async () => {
    const sender = start();
    await drive(sender, 20, (t) => (t % 2 ? position(north(8 * t), { accuracy: 150 }) : position(Number.NaN)));
    expect(sends).toEqual([]);
    await drive(sender, 2, (t) => position(north(8 * t), { accuracy: 30 }));
    expect(sends.map((s) => s.t)).toEqual([21]);
    sender.stop();
  });

  it("a failed send is dropped: 5 s later the latest fix goes, never a backlog", async () => {
    const outcomes: (() => Promise<SendOutcome>)[] = [
      () => Promise.reject(new TypeError("Failed to fetch")), // no network
      async () => ({ kind: "failed" }), // 500 / 429
    ];
    reply = () => (outcomes.shift() ?? (async () => answered("on_the_way")))();
    const sender = start();
    await drive(sender, 22, (t) => position(north(8 * t)));
    expect(sends.map((s) => s.t)).toEqual([1, 6, 11, 21]);
    expect(sends.map((s) => s.payload.lat)).toEqual([0, 5, 10, 20].map((t) => Math.round(north(8 * t) * 1e5) / 1e5));
    sender.stop();
  });

  it("keeps going while arrived; stops by itself once the status moves on", async () => {
    reply = async () => (sends.length < 3 ? answered("arrived") : answered("inspecting")); // the 3rd answer
    const sender = start();
    await drive(sender, 60, (t) => position(north(8 * t)));
    expect(sends.map((s) => s.t)).toEqual([1, 11, 21]);
    expect(onStop).toHaveBeenCalledExactlyOnceWith("inspecting");
    expect(sender.running).toBe(false);
  });

  it("stops by itself when the server refuses (signed out, or no longer their job)", async () => {
    reply = async () => ({ kind: "refused" });
    const sender = start();
    await drive(sender, 30, (t) => position(north(8 * t)));
    expect(sends).toHaveLength(1);
    expect(onStop).toHaveBeenCalledExactlyOnceWith(null);
    expect(sender.running).toBe(false);
  });

  it("stop(): nothing more is sent, later positions are ignored, and onStop isn't called", async () => {
    const sender = start();
    await drive(sender, 2, (t) => position(north(8 * t)));
    sender.stop();
    await drive(sender, 60, (t) => position(north(8 * t)));
    expect(sends.map((s) => s.t)).toEqual([1]);
    expect(onStop).not.toHaveBeenCalled();
  });

  it("stopped while a request is out: its answer changes nothing", async () => {
    for (const late of [answered("on_the_way"), answered("cancelled"), { kind: "refused" } as const]) {
      let answer!: (o: SendOutcome) => void;
      reply = () => new Promise((resolve) => (answer = resolve));
      const sends0 = sends.length;
      const sender = start();
      await drive(sender, 2, (t) => position(north(8 * t)));
      expect(sends).toHaveLength(sends0 + 1);
      sender.stop();
      answer(late);
      await drive(sender, 40, (t) => position(north(8 * t)));
      expect(sends).toHaveLength(sends0 + 1);
    }
    expect(onStop).not.toHaveBeenCalled();
  });

  it("uses the given clock", async () => {
    let clock = T0;
    const post = vi.fn(async () => answered("on_the_way"));
    const sender = createJourneySender({ post, onStop, now: () => clock });
    sender.push(position(north(0), {}, T0));
    clock = T0 + 121_000; // by this clock the fix is too old to send
    await vi.advanceTimersByTimeAsync(1000);
    expect(post).not.toHaveBeenCalled();
    clock = T0 + 60_000;
    await vi.advanceTimersByTimeAsync(1000);
    expect(post).toHaveBeenCalledOnce();
    sender.stop();
  });
});
