import { ImageResponse } from "next/og";
import { HOUSE_MARK_SVG } from "@/lib/brand/logo-svg";
import { svgDataUri } from "@/lib/brand/svg-data-uri";

/**
 * iOS home-screen icon (PNG, full-bleed navy — iOS rounds the corners itself). A route, not
 * `app/apple-icon.tsx`: file icons would override the theme's own icon (AC-T20, root layout).
 */
export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#123B69" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={svgDataUri(HOUSE_MARK_SVG)} width={128} height={128} alt="" />
      </div>
    ),
    { width: 180, height: 180 },
  );
}
