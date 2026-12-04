import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";

/**
 * The working partner app (Home · Jobs · Earnings · Profile) renders only for approved partners;
 * everyone else goes to the wizard or the status screen (P3-T04). Use inside <Suspense>.
 */
export async function ApprovedPartnerGate({ locale, children }: { locale: string; children: React.ReactNode }) {
  await requireApprovedPartner(locale);
  return <>{children}</>;
}
