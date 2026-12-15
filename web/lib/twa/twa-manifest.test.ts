import { describe, expect, it } from "vitest";
import { manifestIcons, parseHost, twaManifest, TWA_MIN_SDK } from "./twa-manifest";

// P7-T11 (02-architecture §5.1): Bubblewrap's config per app — fixed choices, icons from the live
// web manifest, version and signing key kept on a rerun.

const customerManifest = {
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/app/icon-512.png?v=abc", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/app/maskable-512.png?v=abc", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

describe("parseHost", () => {
  it("takes a bare domain, with https:// or a trailing slash; nothing else", () => {
    expect(parseHost("gharcare.in")).toBe("gharcare.in");
    expect(parseHost(" HTTPS://www.GharCare.in/ ")).toBe("www.gharcare.in");
    for (const bad of ["", "localhost", "http://gharcare.in", "gharcare.in/app", "ghar care.in", "-x.in", "gharcare.i"]) expect(parseHost(bad), bad).toBeNull();
  });
});

describe("manifestIcons", () => {
  it("the 512 px any and maskable icons as absolute URLs", () => {
    expect(manifestIcons(customerManifest, "gharcare.in")).toEqual({
      iconUrl: "https://gharcare.in/icons/app/icon-512.png?v=abc",
      maskableIconUrl: "https://gharcare.in/icons/app/maskable-512.png?v=abc",
    });
  });

  it("an icon without purpose counts as any; no maskable is fine; no 512 icon is an error", () => {
    expect(manifestIcons({ icons: [{ src: "https://cdn.example/i.png", sizes: "192x192 512x512" }] }, "gharcare.in")).toEqual({ iconUrl: "https://cdn.example/i.png", maskableIconUrl: null });
    expect(() => manifestIcons({ icons: [{ src: "/i.png", sizes: "192x192" }, { src: "/n.png" }, { sizes: "512x512" }, { src: "/m.png", sizes: "512x512", purpose: "maskable" }] }, "gharcare.in")).toThrow("no 512x512 icon");
    expect(() => manifestIcons({}, "gharcare.in")).toThrow("no 512x512 icon");
  });
});

describe("twaManifest", () => {
  it("customer: start /, notifications, no location delegation, first version", () => {
    const m = twaManifest("customer", { host: "gharcare.in", webManifest: customerManifest });
    expect(m).toMatchObject({
      packageId: "in.gharcare.app",
      host: "gharcare.in",
      name: "GharCare",
      launcherName: "GharCare",
      display: "standalone",
      orientation: "portrait",
      themeColor: "#0B2B50",
      backgroundColor: "#F5F7FA",
      enableNotifications: true,
      startUrl: "/",
      iconUrl: "https://gharcare.in/icons/app/icon-512.png?v=abc",
      maskableIconUrl: "https://gharcare.in/icons/app/maskable-512.png?v=abc",
      appVersion: "1",
      appVersionCode: 1,
      signingKey: { path: "./android.keystore", alias: "android" },
      webManifestUrl: "https://gharcare.in/manifest.webmanifest",
      fullScopeUrl: "https://gharcare.in/",
      fallbackType: "customtabs",
      features: {},
      minSdkVersion: TWA_MIN_SDK,
    });
  });

  it("partner: start /partner, location delegation, own package; a rerun keeps version and key", () => {
    const m = twaManifest("partner", {
      host: "gharcare.in",
      packageId: "in.gharcare.mechanic",
      webManifest: { icons: [{ src: "/icons/partner-512.png", sizes: "512x512", purpose: "any" }] },
      previous: { appVersion: "1.3", appVersionCode: 7, signingKey: { path: "./partner.keystore", alias: "partner" } },
    });
    expect(m).toMatchObject({ packageId: "in.gharcare.mechanic", name: "GharCare Partner", launcherName: "GC Partner", startUrl: "/partner", appVersion: "1.3", appVersionCode: 7, signingKey: { path: "./partner.keystore", alias: "partner" } });
    expect(m.features).toEqual({ locationDelegation: { enabled: true } });
    expect(m.webManifestUrl).toBe("https://gharcare.in/en/partner/manifest.webmanifest");
    expect("maskableIconUrl" in m).toBe(false);
  });

  it("odd previous values fall back to the defaults; a bad package name is refused", () => {
    const m = twaManifest("customer", { host: "gharcare.in", webManifest: customerManifest, previous: { appVersion: " ", appVersionCode: 0, signingKey: { path: "", alias: "a" } } });
    expect(m).toMatchObject({ appVersion: "1", appVersionCode: 1, signingKey: { path: "./android.keystore", alias: "android" } });
    expect(twaManifest("customer", { host: "gharcare.in", webManifest: customerManifest, previous: { appVersionCode: 2.5, signingKey: "x" } }).appVersionCode).toBe(1);
    expect(() => twaManifest("customer", { host: "gharcare.in", packageId: "gharcare", webManifest: customerManifest })).toThrow("not an Android package name");
  });
});
