import { ImageResponse } from "next/og";
import { PARTNER_HOUSE_MARK_SVG } from "./logo-svg";
import { svgDataUri } from "./svg-data-uri";

const NAVY_900 = "#0B2B50";

/**
 * PNG icons of the "GharCare Partner" install (ADR-011, P3-T12), drawn at build time.
 * `rounded` = a tile with rounded corners on transparent (purpose "any"); otherwise full-bleed
 * navy for maskable / iOS icons, which the system crops itself. `mark` = size of the house mark.
 */
export function partnerIcon(size: number, mark: number, { rounded = false }: { rounded?: boolean } = {}) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: NAVY_900,
          borderRadius: rounded ? Math.round(size * 0.22) : 0,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={svgDataUri(PARTNER_HOUSE_MARK_SVG)} width={mark} height={mark} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
