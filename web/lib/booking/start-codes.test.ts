import { beforeEach, describe, expect, it } from "vitest";
import {
  START_CODE_MAX_AGE_MS,
  clearStartCodes,
  forgetStartCode,
  parseStartCodes,
  readStartCodesRaw,
  saveStartCode,
} from "./start-codes";

const a = { bookingId: "b-1", bookingCode: "GC2612-00001", service: "AC Repair", code: "0583" };
const b = { bookingId: "b-2", bookingCode: "GC2612-00002", service: "Fridge Repair", code: "4821" };
const T = 1_800_000_000_000;
const saved = (now = T) => parseStartCodes(readStartCodesRaw(), now);

beforeEach(() => localStorage.clear());

describe("start codes kept on the phone (P3-T11)", () => {
  it("saves, replaces the same booking's code, and lists newest first", () => {
    saveStartCode(a, T);
    saveStartCode(b, T + 1000);
    saveStartCode({ ...a, code: "1111" }, T + 2000);
    expect(saved(T + 3000)).toEqual([
      { ...a, code: "1111", savedAt: T + 2000 },
      { ...b, savedAt: T + 1000 },
    ]);
  });

  it("forgets one booking; forgetting the last removes the key", () => {
    saveStartCode(a, T);
    saveStartCode(b, T);
    forgetStartCode("b-1", T);
    expect(saved().map((s) => s.bookingId)).toEqual(["b-2"]);
    forgetStartCode("b-2", T);
    expect(readStartCodesRaw()).toBeNull();
    forgetStartCode("nothing-saved", T); // no-op
    expect(readStartCodesRaw()).toBeNull();
  });

  it("drops codes older than 15 days", () => {
    saveStartCode(a, T);
    expect(saved(T + START_CODE_MAX_AGE_MS - 1)).toHaveLength(1);
    expect(saved(T + START_CODE_MAX_AGE_MS)).toEqual([]);
    saveStartCode(b, T + START_CODE_MAX_AGE_MS); // pruned on the next write
    expect(JSON.parse(readStartCodesRaw()!)).toHaveLength(1);
  });

  it("sign out clears everything", () => {
    saveStartCode(a, T);
    saveStartCode(b, T);
    clearStartCodes();
    expect(readStartCodesRaw()).toBeNull();
  });

  it("ignores broken or foreign stored data", () => {
    expect(parseStartCodes(null)).toEqual([]);
    expect(parseStartCodes("not json")).toEqual([]);
    expect(parseStartCodes('{"a":1}')).toEqual([]);
    const mixed = JSON.stringify([{ ...a, savedAt: T }, { ...b, code: "12345", savedAt: T }, { bookingId: "x" }, null]);
    expect(parseStartCodes(mixed, T)).toEqual([{ ...a, savedAt: T }]);
  });
});
