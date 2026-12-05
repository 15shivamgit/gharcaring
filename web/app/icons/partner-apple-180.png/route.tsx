import { partnerIcon } from "@/lib/brand/partner-icon";

/** "GharCare Partner" icon (ADR-011, P3-T12): 180 × 180 iOS home-screen icon: full-bleed (iOS rounds the corners). */
export function GET() {
  return partnerIcon(180, 128);
}
