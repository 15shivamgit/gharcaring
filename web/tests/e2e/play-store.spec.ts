import { expect, test } from "@playwright/test";
import { TWA_APPS, TWA_APP_INFO } from "../../lib/twa/apps";
import { twaManifest } from "../../lib/twa/twa-manifest";

/*
 * P7-T11 (02-architecture §5.1): what the Play Store apps need from the site. Asset links name the
 * customer app with the e2e fingerprint (playwright.config.ts) and not the partner app (none set);
 * both web manifests give Bubblewrap a config whose icons load as 512 px PNGs.
 */

test("asset links: JSON at the exact URL, the customer app with its fingerprint", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "site-level check, once");
  const res = await request.get("/.well-known/assetlinks.json", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/json");
  expect(await res.json()).toEqual([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: "in.gharcare.app",
        sha256_cert_fingerprints: ["A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90"],
      },
    },
  ]);
});

test("both web manifests make a Bubblewrap config with working 512 px icons", async ({ request, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "site-level check, once");
  const host = "gharcare.example.in";
  for (const app of TWA_APPS) {
    const manifest = await (await request.get(TWA_APP_INFO[app].manifestPath)).json();
    expect(manifest.start_url, app).toBe(TWA_APP_INFO[app].startUrl);
    const config = twaManifest(app, { host, webManifest: manifest });
    for (const url of [config.iconUrl, config.maskableIconUrl!]) {
      expect(url, app).toBeTruthy();
      const icon = await request.get(url.replace(`https://${host}`, baseURL!));
      expect(icon.status(), url).toBe(200);
      expect(icon.headers()["content-type"], url).toBe("image/png");
      const png = await icon.body();
      // IHDR width and height (bytes 16–23).
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], url).toEqual([512, 512]);
    }
  }
});
