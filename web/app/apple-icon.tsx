import { ImageResponse } from "next/og";
import { HOUSE_MARK_SVG, svgDataUri } from "@/lib/brand/logo-svg";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** iOS home-screen icon (PNG, full-bleed navy — iOS rounds the corners itself). */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#123B69" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={svgDataUri(HOUSE_MARK_SVG)} width={128} height={128} alt="" />
      </div>
    ),
    size,
  );
}
