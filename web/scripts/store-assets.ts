/**
 * `pnpm store:assets --base https://gharcare.in` (P7-T11, 02-architecture §5.1, guides/08): Play
 * listing pictures for both apps, in English and Hindi, into `android/store/out/` (git-ignored):
 *   - phone screenshots of the public screens, 1080 × 1920 (9:16, inside Play's 2:1 limit);
 *   - the 1024 × 500 feature graphic.
 * Signed-in screens (booking, tracking a job, the partner's jobs) are added from a real phone.
 * Uses the Playwright Chromium already installed for the e2e tests (`--chrome` for installed Chrome).
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { TWA_APPS, type TwaApp } from "../lib/twa/apps";

const NAVY_900 = "#0b2b50";
const NAVY_700 = "#123b69";
const ORANGE_500 = "#f28c20";

const LOCALES = ["en", "hi"] as const;
type Locale = (typeof LOCALES)[number];

/** The public screens shown per app, in listing order. */
const SCREENS: Record<TwaApp, (l: Locale) => string[]> = {
  customer: (l) => [`/${l}`, `/${l}/services/ac-repair`, `/${l}/track`, `/${l}/faq`],
  partner: (l) => [`/${l}/become-a-partner`, `/${l}/login`],
};

const GRAPHIC: Record<TwaApp, { icon: string; title: Record<Locale, string>; line: Record<Locale, string> }> = {
  customer: {
    icon: "/icons/icon-512.png",
    title: { en: "GharCare", hi: "GharCare" },
    line: { en: "Verified technicians for home appliance repair", hi: "घरेलू उपकरण रिपेयर के लिए वेरिफ़ाइड टेक्नीशियन" },
  },
  partner: {
    icon: "/icons/partner-512.png",
    title: { en: "GharCare Partner", hi: "GharCare पार्टनर" },
    line: { en: "Repair jobs near you, paid on time", hi: "आपके पास रिपेयर के काम, समय पर भुगतान" },
  },
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function main() {
  const base = (arg("base") ?? "").replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+$/.test(base)) throw new Error("usage: pnpm store:assets --base https://gharcare.in");
  const out = resolve(process.cwd(), "..", "android", "store", "out");
  const browser = await chromium.launch(process.argv.includes("--chrome") ? { channel: "chrome" } : {});
  try {
    for (const app of TWA_APPS) {
      for (const locale of LOCALES) {
        const dir = resolve(out, app, locale);
        mkdirSync(dir, { recursive: true });

        // Phone screenshots: no cookie banner (answered) and no popup (taken before its trigger).
        const context = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: locale === "hi" ? "hi-IN" : "en-IN" });
        await context.addInitScript(() => localStorage.setItem("gc-consent", JSON.stringify({ choice: "denied", kinds: ["ga4", "ads", "pixel"], at: new Date().toISOString() })));
        const page = await context.newPage();
        const paths = SCREENS[app](locale);
        for (const [i, path] of paths.entries()) {
          await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
          await page.screenshot({ path: resolve(dir, `phone-${i + 1}.png`) });
        }
        await context.close();

        // Feature graphic.
        const g = GRAPHIC[app];
        const graphic = await browser.newPage({ viewport: { width: 1024, height: 500 } });
        await graphic.setContent(
          `<!doctype html><html lang="${locale}"><body style="margin:0;width:1024px;height:500px;display:flex;align-items:center;gap:48px;padding:0 72px;box-sizing:border-box;background:linear-gradient(135deg,${NAVY_900},${NAVY_700});font-family:'Noto Sans Devanagari','Segoe UI',Roboto,Arial,sans-serif;color:#fff">
            <img src="${base}${g.icon}" width="200" height="200" style="border-radius:44px;flex:none" alt="">
            <div><div style="font-size:64px;font-weight:800;line-height:1.1">${escape(g.title[locale])}</div>
            <div style="margin-top:20px;font-size:32px;line-height:1.35;color:#d6e2f0">${escape(g.line[locale])}</div>
            <div style="margin-top:28px;width:96px;height:8px;border-radius:4px;background:${ORANGE_500}"></div></div>
          </body></html>`,
          { waitUntil: "networkidle" },
        );
        await graphic.screenshot({ path: resolve(dir, "feature-graphic.png") });
        await graphic.close();
        console.log(`${app}/${locale}: ${paths.length} screenshots + feature graphic → ${dir}`);
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
