import path from "node:path";
import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";
import { contentSecurityPolicy } from "./lib/security/csp";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "geolocation=(self), camera=(self), microphone=(), payment=(self)",
  },
  // P8-T05: fixed at build time; `upgrade-insecure-requests` only when the site itself is https.
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy({
      dev: process.env.NODE_ENV === "development",
      https: (process.env.NEXT_PUBLIC_SITE_URL ?? "").startsWith("https://"),
    }),
  },
];

// Service catalog and public settings caches (lib/catalog/cached.ts, lib/settings/cached.ts):
// re-read from MySQL at most once an hour. E2E builds shorten it (CATALOG_REVALIDATE_SECONDS)
// to test that a change made straight in the database shows up.
const catalogRevalidate = Number(process.env.CATALOG_REVALIDATE_SECONDS) || 60 * 60;

const nextConfig: NextConfig = {
  cacheLife: {
    catalog: { stale: 5 * 60, revalidate: catalogRevalidate, expire: 24 * 60 * 60 },
    settings: { stale: 5 * 60, revalidate: catalogRevalidate, expire: 24 * 60 * 60 },
    // Maps vendor answers (P4-T02, 05 §4): searches for a day, reverse geocodes for 30 days.
    mapsSearch: { stale: 5 * 60, revalidate: 24 * 60 * 60, expire: 24 * 60 * 60 },
    mapsPlaces: { stale: 5 * 60, revalidate: 30 * 24 * 60 * 60, expire: 30 * 24 * 60 * 60 },
  },
  // Static shell + streamed dynamic parts (see docs/specs/02-architecture.md).
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Booking confirm sends up to 3 photos × 400 KB with the form (P2-T06).
    serverActions: { bodySizeLimit: "2mb" },
    // Keeps failed navigations / Server Actions pending and retries when the
    // connection returns (pairs with the useOffline() hook).
    useOffline: true,
  },
  poweredByHeader: false,
  // Invoice PDFs (P7-T07, ADR-034): pdfkit reads its own data files at runtime, so it runs from node_modules.
  serverExternalPackages: ["pdfkit"],
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Hostinger's build servers can't run Turbopack from Next.js 16.3.3 on, so the deployed app is built
  // with webpack (`pnpm build:hostinger`, guides/07 §2). Webpack ignores the rule above: without this
  // one the build passes but the site has no styles. The loader works for both. The file is named
  // whole: Next.js drops its own CSS support when a rule's pattern matches every .css file.
  webpack(config: { module: { rules: unknown[] } }) {
    config.module.rules.push({ include: path.resolve("app/globals.css"), enforce: "pre", loader: "@tailwindcss/turbopack" });
    return config;
  },
};

export default withSerwist(nextConfig);
