import { partnerIcon } from "@/lib/brand/partner-icon";

/** "GharCare Partner" icon (ADR-011, P3-T12): 192 × 192, rounded tile (purpose "any"). */
export function GET() {
  return partnerIcon(192, 132, { rounded: true });
}
