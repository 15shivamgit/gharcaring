/**
 * `pnpm twa:manifest --host <domain>` (P7-T11, 02-architecture §5.1, guides/08): writes Bubblewrap's
 * `android/customer/twa-manifest.json` and `android/partner/twa-manifest.json`. The site must be live
 * on that domain: the icons are read from its web manifests. A rerun keeps each file's version and
 * signing key. Packages: TWA_CUSTOMER_PACKAGE / TWA_PARTNER_PACKAGE from env, else the defaults.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { TWA_APPS, TWA_APP_INFO } from "../lib/twa/apps";
import { parseHost, twaManifest } from "../lib/twa/twa-manifest";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const host = parseHost(arg("host") ?? "");
  if (!host) throw new Error("usage: pnpm twa:manifest --host gharcare.in (the live HTTPS domain)");
  for (const app of TWA_APPS) {
    const info = TWA_APP_INFO[app];
    const url = `https://${host}${info.manifestPath}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}: is the site live on ${host}?`);
    const webManifest = (await res.json()) as { icons?: unknown };
    const file = resolve(process.cwd(), "..", "android", app, "twa-manifest.json");
    const previous = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : null;
    const json = twaManifest(app, { host, packageId: process.env[info.packageEnv], webManifest, previous });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
    console.log(`${app}: ${json.packageId} v${json.appVersion} (${json.appVersionCode}) → ${file}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
