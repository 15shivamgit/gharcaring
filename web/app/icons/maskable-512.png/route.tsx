import { ImageResponse } from "next/og";
import { HOUSE_MARK_SVG } from "@/lib/brand/logo-svg";
import { svgDataUri } from "@/lib/brand/svg-data-uri";

/**
 * Maskable PWA icon: full navy background with the mark inside the central
 * safe zone (~60%), so Android can crop it to any shape.
 */
export async function GET() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#123B69" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={svgDataUri(HOUSE_MARK_SVG)} width={300} height={300} alt="" />
      </div>
    ),
    { width: 512, height: 512 },
  );
}
