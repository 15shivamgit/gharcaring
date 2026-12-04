import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/onboarding-page";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { PersonalStep } from "@/components/partner/personal-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.personal };
}

/** Registration step 1: selfie, name, experience, languages (P3-T02). */
export default async function OnboardingPersonalPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const application = await editableApplication(locale);
  const selfie = application.documents.find((d) => d.docType === "selfie");
  return (
    <div className="space-y-6">
      <OnboardingHeader step="personal" t={t.partner.onb} />
      <p className="text-sm text-ink-muted">{t.partner.onb.savedNote}</p>
      <PersonalStep
        locale={locale}
        initial={{
          fullName: application.fullName ?? "",
          experienceYears: application.experienceYears,
          languages: application.languages,
          selfieFileId: selfie?.fileId ?? null,
          selfieNote: selfie?.status === "rejected" ? (selfie.reviewNote ?? "") : null,
        }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}
