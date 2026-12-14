import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { getTheme } from "@/lib/cms/cached";
import { readAppIconPng } from "@/lib/data/theme";

/*
 * The theme's app icon (AC-T20, 09 §7.9) in every size the site links: drawn from the 512 × 512
 * PNG made when it was saved. Maskable: the picture at 80 % on its corner colour (Android crops
 * the edge); iOS: on that colour too (no transparency). Without a theme icon: today's icons.
 */

const VARIANTS = {
  "icon-192.png": { size: 192, scale: 1, fallback: "/icons/icon-192.png" },
  "icon-512.png": { size: 512, scale: 1, fallback: "/icons/icon-512.png" },
  "maskable-512.png": { size: 512, scale: 0.8, fallback: "/icons/maskable-512.png" },
  "apple-180.png": { size: 180, scale: 1, fallback: "/icons/apple-180.png" },
  "favicon-48.png": { size: 48, scale: 1, fallback: "/icon.svg" },
} as const;

export async function GET(request: NextRequest, ctx: { params: Promise<{ variant: string }> }) {
  const { variant } = await ctx.params;
  if (!Object.hasOwn(VARIANTS, variant)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  const spec = VARIANTS[variant as keyof typeof VARIANTS];
  const { iconFileId, iconBackground } = await getTheme();
  const png = iconFileId ? await readAppIconPng(iconFileId) : null;
  if (!png) return Response.redirect(new URL(spec.fallback, request.url), 307);

  const background = variant === "maskable-512.png" || variant === "apple-180.png" ? iconBackground : "transparent";
  const side = Math.round(spec.size * spec.scale);
  const image = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/png;base64,${png.toString("base64")}`} width={side} height={side} alt="" />
      </div>
    ),
    { width: spec.size, height: spec.size },
  );
  // Addresses carry `?v=<icon id>`: a new icon gets new addresses.
  image.headers.set("Cache-Control", "public, max-age=86400");
  return image;
}
