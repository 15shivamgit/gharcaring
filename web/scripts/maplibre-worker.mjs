/*
 * Copies MapLibre's worker into public/maplibre/worker-<version>.js (P4-T03). MapLibre 6 starts
 * its worker from a URL; served from our own origin it passes the CSP (`worker-src 'self'`) with no
 * blob: workers. Runs before `next build` and `next dev`; the folder is git-ignored. The version in
 * the name changes the URL with every upgrade (components/map/map-view.tsx asks getVersion()).
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const pkgPath = require.resolve("maplibre-gl/package.json");
const { version } = JSON.parse(readFileSync(pkgPath, "utf8"));
const source = path.join(path.dirname(pkgPath), "dist", "maplibre-gl-worker.mjs");
const dir = path.join(import.meta.dirname, "..", "public", "maplibre");
const name = `worker-${version}.js`;

mkdirSync(dir, { recursive: true });
for (const old of readdirSync(dir)) if (old !== name) rmSync(path.join(dir, old));
copyFileSync(source, path.join(dir, name));
console.log(`maplibre worker → public/maplibre/${name}`);
