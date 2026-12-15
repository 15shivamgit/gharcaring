/*
 * The two Play Store apps (P7-T11, ADR-029, 02-architecture §5.1): Trusted Web Activities built
 * with Bubblewrap. Shared by the asset-links route and the `pnpm twa:manifest` script.
 */

export type TwaApp = "customer" | "partner";
export const TWA_APPS: readonly TwaApp[] = ["customer", "partner"];

export type TwaAppInfo = {
  /** Play package name unless env overrides it. */
  defaultPackage: string;
  packageEnv: string;
  fingerprintsEnv: string;
  name: string;
  launcherName: string;
  startUrl: string;
  /** Path of the live web manifest the icons are read from. */
  manifestPath: string;
  /** The job tracker's GPS: location permission belongs to the app, not to Chrome. */
  locationDelegation: boolean;
};

export const TWA_APP_INFO: Record<TwaApp, TwaAppInfo> = {
  customer: {
    defaultPackage: "in.gharcare.app",
    packageEnv: "TWA_CUSTOMER_PACKAGE",
    fingerprintsEnv: "TWA_CUSTOMER_SHA256",
    name: "GharCare",
    launcherName: "GharCare",
    startUrl: "/",
    manifestPath: "/manifest.webmanifest",
    locationDelegation: false,
  },
  partner: {
    defaultPackage: "in.gharcare.partner",
    packageEnv: "TWA_PARTNER_PACKAGE",
    fingerprintsEnv: "TWA_PARTNER_SHA256",
    name: "GharCare Partner",
    launcherName: "GC Partner",
    startUrl: "/partner",
    manifestPath: "/en/partner/manifest.webmanifest",
    locationDelegation: true,
  },
};

/** An Android application id: two or more dot-separated parts, each a letter then letters, digits or `_`. */
export function isPackageName(value: string): boolean {
  return value.length <= 150 && /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(value);
}
