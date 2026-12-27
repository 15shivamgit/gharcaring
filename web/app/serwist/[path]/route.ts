import { createSerwistRoute } from "@serwist/turbopack";
import { spawnSync } from "node:child_process";
import { inPrecache, precacheUrl } from "@/lib/offline/precache";

// Revision for non-hashed precache entries: the git commit, or a fresh id per build.
const revision =
  spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf-8" }).stdout?.trim() ||
  crypto.randomUUID();

// esbuild: native on Windows (esbuild-wasm has a Windows path bug), wasm elsewhere (default).
const serwist = createSerwistRoute({
  swSrc: "app/sw.ts",
  additionalPrecacheEntries: [
    { url: "/en/offline", revision },
    { url: "/hi/offline", revision },
  ],
  // P4-T03: MapLibre (~1.1 MB) and its worker (~0.5 MB) load only on the map screen; installing
  // the app must not download them. Everything else is far below this (largest chunk ~230 KB).
  maximumFileSizeToCacheInBytes: 400 * 1024,
  manifestTransforms: [(entries) => ({ manifest: entries.filter((e) => inPrecache(e.url)).map((e) => ({ ...e, url: precacheUrl(e.url) })), warnings: [] })],
});

export const generateStaticParams = serwist.generateStaticParams;

/**
 * With cacheComponents, route handlers are dynamic unless their data is cached.
 * The bundled worker is cached per file, so sw.js is produced once at build time.
 */
async function getWorkerFile(path: Promise<string>) {
  "use cache";
  const file = await path;
  const res = await serwist.GET(new Request(`http://localhost/serwist/${file}`), {
    params: Promise.resolve({ path: file }),
  });
  return {
    body: await res.text(),
    contentType: res.headers.get("Content-Type") ?? "application/javascript",
  };
}

export async function GET(_req: Request, { params }: RouteContext<"/serwist/[path]">) {
  const file = await getWorkerFile(params.then((p) => p.path));
  return new Response(file.body, {
    headers: {
      "Content-Type": file.contentType,
      "Service-Worker-Allowed": "/",
      // Browsers must always revalidate the worker script itself.
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
