import { TWA_APPS, TWA_APP_INFO, isPackageName } from "./apps";

/*
 * Digital Asset Links (P7-T11, 02-architecture §5.1): `/.well-known/assetlinks.json` tells Android
 * that our Play apps may open this site full screen. Each app lists the SHA-256 fingerprints of the
 * keys its builds are signed with (Play App Signing key + upload key), from env.
 */

type Env = Record<string, string | undefined>;

export type AssetLinkStatement = {
  relation: ["delegate_permission/common.handle_all_urls"];
  target: { namespace: "android_app"; package_name: string; sha256_cert_fingerprints: string[] };
};

/** `AA:BB:…` (32 bytes, upper case) from a pasted fingerprint with or without colons; null if it isn't one. */
export function normalizeFingerprint(value: string): string | null {
  const hex = value.replace(/:/g, "").toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(hex)) return null;
  return hex.match(/../g)!.join(":");
}

/** The valid fingerprints in a comma- or space-separated list, once each, in order. */
export function parseFingerprints(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[\s,;]+/)) {
    const fp = part ? normalizeFingerprint(part) : null;
    if (fp && !out.includes(fp)) out.push(fp);
  }
  return out;
}

/** The statements for every app that has a valid package name and at least one fingerprint. */
export function assetLinks(env: Env = process.env): AssetLinkStatement[] {
  return TWA_APPS.flatMap((app) => {
    const info = TWA_APP_INFO[app];
    const pkg = env[info.packageEnv]?.trim() || info.defaultPackage;
    const fingerprints = parseFingerprints(env[info.fingerprintsEnv]);
    if (!isPackageName(pkg) || fingerprints.length === 0) return [];
    return [
      {
        relation: ["delegate_permission/common.handle_all_urls"] as ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app" as const, package_name: pkg, sha256_cert_fingerprints: fingerprints },
      },
    ];
  });
}
