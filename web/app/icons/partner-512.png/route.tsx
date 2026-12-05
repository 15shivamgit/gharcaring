import { partnerIcon } from "@/lib/brand/partner-icon";

/** "GharCare Partner" icon (ADR-011, P3-T12): 512 × 512, rounded tile (purpose "any"). */
export function GET() {
  return partnerIcon(512, 352, { rounded: true });
}
