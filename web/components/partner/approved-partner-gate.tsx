import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { ConsentGate } from "@/components/legal/consent-gate";
import { isLocale } from "@/lib/i18n/config";

/**
 * The working partner app (Home · Jobs · Earnings · Profile) renders only for approved partners;
 * everyone else goes to the wizard or the status screen (P3-T04). The re-consent sheet shows over
 * it when the terms changed (AC-T11). Use inside <Suspense>.
 */
export async function ApprovedPartnerGate({ locale, children }: { locale: string; children: React.ReactNode }) {
  const session = await requireApprovedPartner(locale);
  return (
    <>
      {children}
      {isLocale(locale) ? <ConsentGate profile={session.profile} locale={locale} /> : null}
    </>
  );
}
