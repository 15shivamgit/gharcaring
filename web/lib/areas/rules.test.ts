import { describe, expect, it } from "vitest";
import { addressServed, EDGE_TOLERANCE_KM, inAnyArea, interestNote } from "./rules";
import { circleRing } from "@/lib/maps/geo";

// P4-T05 (03 `isServiceable`): inside / on the edge / outside, and the step-2 rule.

const CENTRE = { lat: 25.4182, lng: 86.1272 };
const AREA = { centerLat: CENTRE.lat, centerLng: CENTRE.lng, radiusKm: 15, city: "Begusarai" };
const onEdge = (km: number) => {
  const [lng, lat] = circleRing(CENTRE, km, 4)[1]!;
  return { lat, lng };
};

describe("inAnyArea", () => {
  it("counts the centre, the edge and a hair past it as inside; further out as outside", () => {
    expect(inAnyArea(CENTRE, [AREA])).toBe(true);
    expect(inAnyArea(onEdge(15), [AREA])).toBe(true);
    expect(inAnyArea(onEdge(15 + EDGE_TOLERANCE_KM / 2), [AREA])).toBe(true);
    expect(inAnyArea(onEdge(15.01), [AREA])).toBe(false);
    expect(inAnyArea({ lat: 25.2, lng: 86.25 }, [AREA])).toBe(false); // ~24 km
  });

  it("any of several circles will do; none, or a broken point, is outside", () => {
    const patna = { centerLat: 25.5941, centerLng: 85.1376, radiusKm: 10 };
    expect(inAnyArea({ lat: 25.6, lng: 85.14 }, [AREA, patna])).toBe(true);
    expect(inAnyArea(CENTRE, [])).toBe(false);
    expect(inAnyArea({ lat: Number.NaN, lng: 86 }, [AREA])).toBe(false);
    expect(inAnyArea({ lat: 25, lng: Number.POSITIVE_INFINITY }, [AREA])).toBe(false);
  });
});

describe("addressServed", () => {
  it("judges a pinned address by its pin, even in a served city", () => {
    expect(addressServed({ ...CENTRE, city: "Patna" }, [AREA])).toBe(true);
    expect(addressServed({ lat: 25.2, lng: 86.25, city: "Begusarai" }, [AREA])).toBe(false);
  });

  it("judges one without a pin by its city, in any case", () => {
    expect(addressServed({ lat: null, lng: null, city: " begusarai " }, [AREA])).toBe(true);
    expect(addressServed({ lat: 25.4, lng: null, city: "BEGUSARAI" }, [AREA])).toBe(true);
    expect(addressServed({ lat: null, lng: null, city: "Patna" }, [AREA])).toBe(false);
  });
});

describe("interestNote", () => {
  it("gives the PIN and the pin to about a kilometre, never more", () => {
    expect(interestNote({ pincode: "851101", lat: 25.41823, lng: 86.12726 })).toBe("PIN 851101 · near 25.42, 86.13");
    expect(interestNote({ pincode: "848201", lat: null, lng: null })).toBe("PIN 848201");
  });
});
