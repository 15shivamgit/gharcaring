import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";
import { hasPayoutDetails, resumeStep } from "@/lib/mechanics/application";
import { editableApplication } from "@/lib/mechanics/partner-routing";

/** "Continue registration": resumes at the first step that still has something missing (P3-T02/T03). */
export default async function OnboardingIndexPage() {
  const locale = await getLocale();
  const application = await editableApplication(locale);
  redirect(`/${locale}/partner/onboarding/${resumeStep(application.missing, hasPayoutDetails(application))}`);
}
