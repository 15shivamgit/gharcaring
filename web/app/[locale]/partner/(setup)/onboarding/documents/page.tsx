import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/onboarding-page";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { DocumentsStep } from "@/components/partner/documents-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.documents };
}

/** Registration step 3: ID kind, ID photos, optional certificate (P3-T03, FR-M-02). */
export default async function OnboardingDocumentsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const application = await editableApplication(locale);
  const docs = Object.fromEntries(
    application.documents
      .filter((d) => d.docType !== "selfie")
      .map((d) => [d.docType, { fileId: d.fileId, status: d.status, note: d.reviewNote }]),
  );
  return (
    <div className="space-y-6">
      <OnboardingHeader step="documents" backHref={`/${locale}/partner/onboarding/skills`} t={t.partner.onb} />
      <DocumentsStep locale={locale} initial={{ idKind: application.idKind, docs }} t={t.partner.onb} te={t.errors} />
    </div>
  );
}
