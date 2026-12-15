import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_KEY,
  consentBannerOpen,
  consentSnapshot,
  parseConsent,
  readConsentSnapshot,
  reopenConsent,
  saveConsent,
  setConsentBannerOpen,
  subscribeConsent,
  tagKinds,
} from "./consent";

// AC-T22 (09 §7.13): the cookie answer on this device, per kind of tag.

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("tagKinds / parseConsent", () => {
  it("kinds in a fixed order", () => {
    expect(tagKinds({ ga4: "G-1", metaPixel: "1", googleAds: "AW-1" })).toEqual(["ga4", "ads", "pixel"]);
    expect(tagKinds({ ga4: "", metaPixel: "1", googleAds: "" })).toEqual(["pixel"]);
    expect(tagKinds({ ga4: "", metaPixel: "", googleAds: "" })).toEqual([]);
  });

  it("an answer counts only for the kinds it was given for", () => {
    const raw = JSON.stringify({ choice: "granted", kinds: ["ga4"] });
    expect(parseConsent(raw, ["ga4"])).toBe("granted");
    expect(parseConsent(raw, ["ga4", "pixel"])).toBeNull(); // a new kind asks again
    expect(parseConsent(JSON.stringify({ choice: "denied", kinds: ["ga4", "pixel"] }), ["pixel"])).toBe("denied");
    for (const bad of [null, "", "{", "null", JSON.stringify({ choice: "maybe", kinds: [] }), JSON.stringify({ choice: "granted" })]) expect(parseConsent(bad, ["ga4"])).toBeNull();
  });
});

describe("the store", () => {
  it("saves, re-opens, and tells listeners (also other tabs)", () => {
    const listener = vi.fn();
    const stop = subscribeConsent(listener);
    expect(readConsentSnapshot(consentSnapshot())).toEqual({ reopened: false, raw: null });

    saveConsent("granted", ["ga4", "ads"]);
    const stored = JSON.parse(localStorage.getItem(CONSENT_KEY)!);
    expect(stored).toMatchObject({ choice: "granted", kinds: ["ga4", "ads"] });
    expect(readConsentSnapshot(consentSnapshot()).raw).toBe(localStorage.getItem(CONSENT_KEY));
    expect(listener).toHaveBeenCalledTimes(1);

    reopenConsent();
    expect(readConsentSnapshot(consentSnapshot()).reopened).toBe(true);
    saveConsent("denied", ["ga4"]);
    expect(readConsentSnapshot(consentSnapshot()).reopened).toBe(false);

    window.dispatchEvent(new StorageEvent("storage"));
    expect(listener).toHaveBeenCalledTimes(4);
    stop();
    reopenConsent();
    expect(listener).toHaveBeenCalledTimes(4);
    saveConsent("denied", []);
  });

  it("the banner flag only notifies on a change", () => {
    const listener = vi.fn();
    const stop = subscribeConsent(listener);
    setConsentBannerOpen(true);
    setConsentBannerOpen(true);
    expect(consentBannerOpen()).toBe(true);
    setConsentBannerOpen(false);
    expect(consentBannerOpen()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it("no storage (private mode): asked again, nothing breaks", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(consentSnapshot()).toBe("0");
    expect(() => saveConsent("granted", ["ga4"])).not.toThrow();
  });
});
