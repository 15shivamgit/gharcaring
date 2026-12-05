import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/partner-routing";
import { selfWizard } from "@/lib/mechanics/wizard";
import { DocumentsScreen } from "@/components/partner/onboarding-screens";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.documents };
}

/** Registration step 3: ID kind, ID photos, optional certificate (P3-T03, FR-M-02). */
export default async function OnboardingDocumentsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Session first: it makes the page dynamic, so the build never runs the screen's DB reads.
  const application = await editableApplication(locale);
  return <DocumentsScreen application={application} target={selfWizard(locale)} locale={locale} t={t} />;
}
