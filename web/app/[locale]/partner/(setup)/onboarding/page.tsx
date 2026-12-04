import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";
import { firstIncompleteStep } from "@/lib/mechanics/application";
import { editableApplication } from "@/lib/mechanics/onboarding-page";

/** "Continue registration": resumes at the first step that still has something missing (P3-T02). */
export default async function OnboardingIndexPage() {
  const locale = await getLocale();
  const application = await editableApplication(locale);
  const step = firstIncompleteStep(application.missing);
  // Documents and payout open in P3-T03; until then both land on the documents step.
  redirect(`/${locale}/partner/onboarding/${step === "payout" ? "documents" : step}`);
}
