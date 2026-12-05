import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/partner-routing";
import { selfWizard } from "@/lib/mechanics/wizard";
import { PayoutScreen } from "@/components/partner/onboarding-screens";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.payout };
}

/** Registration step 4: UPI ID or bank account, optional (P3-T03, FR-M-03). */
export default async function OnboardingPayoutPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Session first: it makes the page dynamic, so the build never runs the screen's DB reads.
  const application = await editableApplication(locale);
  return <PayoutScreen application={application} target={selfWizard(locale)} locale={locale} t={t} />;
}
