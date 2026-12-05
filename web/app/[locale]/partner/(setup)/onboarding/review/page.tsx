import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/partner-routing";
import { selfWizard } from "@/lib/mechanics/wizard";
import { ReviewScreen } from "@/components/partner/onboarding-screens";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.reviewTitle };
}

/** The last wizard screen (P3-T03): everything entered, an edit link per step, and submit. */
export default async function OnboardingReviewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Session first: it makes the page dynamic, so the build never runs the screen's DB reads.
  const application = await editableApplication(locale);
  return <ReviewScreen application={application} target={selfWizard(locale)} locale={locale} t={t} />;
}
