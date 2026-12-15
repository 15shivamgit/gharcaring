import { TWA_APP_INFO, isPackageName, type TwaApp } from "./apps";

/*
 * Bubblewrap's `twa-manifest.json` for one app (P7-T11, 02-architecture §5.1). Bubblewrap builds the
 * Android project from it. Fixed choices live here; the icons come from the live web manifest (so
 * the Theme's app icon is used when set); a rerun keeps the version and signing key already there.
 * Field names follow @bubblewrap/core 1.28 (`TwaManifestJson`).
 */

/** The brand colours of the Android shell (status bar, navigation bar, splash). */
export const TWA_THEME_COLOR = "#0B2B50";
export const TWA_BACKGROUND_COLOR = "#F5F7FA";
/** Bubblewrap's lowest supported Android (7.0). */
export const TWA_MIN_SDK = 24;

type ManifestIcon = { src?: unknown; sizes?: unknown; purpose?: unknown };
type WebManifest = { icons?: unknown };

export type TwaManifestJson = {
  packageId: string;
  host: string;
  name: string;
  launcherName: string;
  display: "standalone";
  orientation: "portrait";
  themeColor: string;
  themeColorDark: string;
  navigationColor: string;
  navigationColorDark: string;
  navigationDividerColor: string;
  navigationDividerColorDark: string;
  backgroundColor: string;
  enableNotifications: true;
  startUrl: string;
  iconUrl: string;
  maskableIconUrl?: string;
  splashScreenFadeOutDuration: number;
  signingKey: { path: string; alias: string };
  appVersion: string;
  appVersionCode: number;
  shortcuts: [];
  generatorApp: string;
  webManifestUrl: string;
  fallbackType: "customtabs";
  features: { locationDelegation?: { enabled: true } };
  alphaDependencies: { enabled: false };
  enableSiteSettingsShortcut: true;
  isChromeOSOnly: false;
  isMetaQuest: false;
  fullScopeUrl: string;
  minSdkVersion: number;
};

/** The bare host from `gharcare.in`, `https://gharcare.in/` or `www.gharcare.in`; null if it isn't one. */
export function parseHost(value: string): string | null {
  const host = value
    .trim()
    .replace(/^https:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ? host : null;
}

function iconWith(icons: ManifestIcon[], purpose: "any" | "maskable"): string | null {
  const hit = icons.find((icon) => {
    const sizes = typeof icon.sizes === "string" ? icon.sizes.split(/\s+/) : [];
    const purposes = typeof icon.purpose === "string" ? icon.purpose.split(/\s+/) : ["any"];
    return typeof icon.src === "string" && sizes.includes("512x512") && purposes.includes(purpose);
  });
  return hit ? (hit.src as string) : null;
}

/** The 512 px `any` and `maskable` icons of a web manifest as absolute URLs on `host`. */
export function manifestIcons(manifest: WebManifest, host: string): { iconUrl: string; maskableIconUrl: string | null } {
  const icons = Array.isArray(manifest.icons) ? (manifest.icons as ManifestIcon[]) : [];
  const any = iconWith(icons, "any");
  if (!any) throw new Error("the web manifest has no 512x512 icon");
  const maskable = iconWith(icons, "maskable");
  const abs = (src: string) => new URL(src, `https://${host}/`).toString();
  return { iconUrl: abs(any), maskableIconUrl: maskable ? abs(maskable) : null };
}

type Kept = { appVersion?: unknown; appVersionCode?: unknown; signingKey?: unknown };

/** What a rerun keeps from the file already there: the release numbers and the signing key. */
function kept(previous: Kept | null) {
  const code = previous?.appVersionCode;
  const version = previous?.appVersion;
  const key = previous?.signingKey as { path?: unknown; alias?: unknown } | undefined;
  return {
    appVersionCode: typeof code === "number" && Number.isInteger(code) && code > 0 ? code : 1,
    appVersion: typeof version === "string" && version.trim() ? version : "1",
    signingKey:
      key && typeof key.path === "string" && typeof key.alias === "string" && key.path && key.alias
        ? { path: key.path, alias: key.alias }
        : { path: "./android.keystore", alias: "android" },
  };
}

export function twaManifest(
  app: TwaApp,
  { host, packageId, webManifest, previous = null }: { host: string; packageId?: string; webManifest: WebManifest; previous?: Kept | null },
): TwaManifestJson {
  const info = TWA_APP_INFO[app];
  const pkg = packageId?.trim() || info.defaultPackage;
  if (!isPackageName(pkg)) throw new Error(`not an Android package name: ${pkg}`);
  const origin = `https://${host}`;
  const { iconUrl, maskableIconUrl } = manifestIcons(webManifest, host);
  return {
    packageId: pkg,
    host,
    name: info.name,
    launcherName: info.launcherName,
    display: "standalone",
    orientation: "portrait",
    themeColor: TWA_THEME_COLOR,
    themeColorDark: TWA_THEME_COLOR,
    navigationColor: TWA_THEME_COLOR,
    navigationColorDark: TWA_THEME_COLOR,
    navigationDividerColor: "#00000000",
    navigationDividerColorDark: "#00000000",
    backgroundColor: TWA_BACKGROUND_COLOR,
    enableNotifications: true,
    startUrl: info.startUrl,
    iconUrl,
    ...(maskableIconUrl ? { maskableIconUrl } : {}),
    splashScreenFadeOutDuration: 300,
    ...kept(previous),
    shortcuts: [],
    generatorApp: "bubblewrap-cli",
    webManifestUrl: `${origin}${info.manifestPath}`,
    fallbackType: "customtabs",
    features: info.locationDelegation ? { locationDelegation: { enabled: true } } : {},
    alphaDependencies: { enabled: false },
    enableSiteSettingsShortcut: true,
    isChromeOSOnly: false,
    isMetaQuest: false,
    fullScopeUrl: `${origin}/`,
    minSdkVersion: TWA_MIN_SDK,
  };
}
