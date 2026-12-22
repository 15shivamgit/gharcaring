import type { ServiceKind } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import { formatINR } from "@/lib/utils/money";

/** The visit fee as shown: "₹199", or "Free pickup" for a scrap pickup (P8-T18, 06 §16). */
export function feeLabel(service: { kind: ServiceKind; inspectionFeePaise: number }, locale: Locale, freePickup: string): string {
  return service.kind === "scrap" ? freePickup : formatINR(service.inspectionFeePaise, locale);
}
