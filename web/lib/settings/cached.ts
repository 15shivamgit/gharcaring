import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/lib/db/client";
import { getAllSettings } from "@/lib/data/settings";
import { defaultSettings } from "./registry";
import { supportContactFrom, type SupportContact } from "@/lib/support/links";

/*
 * Settings that public (prerendered) pages show: support contact, late-cancel fee, warranty days
 * (P2-T12), partner review time (P3-T04). Cached like the catalog; whoever changes these settings
 * expires SETTINGS_TAG (updateTag in a Server Action, revalidateTag elsewhere). Changes made
 * outside the app (SQL, `pnpm db:seed --set`) show once the cache revalidates (≤ 1 h).
 */

export const SETTINGS_TAG = "settings";

export type PublicSettings = {
  support: SupportContact;
  lateCancelFeePaise: number;
  warrantyDays: number;
  /** Working days a partner application review usually takes (status screen). */
  partnerReviewDays: number;
};

export async function getPublicSettings(): Promise<PublicSettings> {
  "use cache";
  cacheLife("settings");
  cacheTag(SETTINGS_TAG);
  const s = getDb() ? await getAllSettings() : defaultSettings();
  return {
    support: supportContactFrom(s),
    lateCancelFeePaise: s.late_cancel_fee_paise,
    warrantyDays: s.warranty_days,
    partnerReviewDays: s.partner_review_days,
  };
}
