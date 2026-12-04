import type { Metadata } from "next";
import { FileText } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/onboarding-page";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { EmptyState } from "@/components/shared/empty-state";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.documents };
}

/** Registration step 3 — ID documents, then payout and submit, arrive in P3-T03. */
export default async function OnboardingDocumentsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await editableApplication(locale);
  return (
    <div className="space-y-6">
      <OnboardingHeader step="documents" backHref={`/${locale}/partner/onboarding/skills`} t={t.partner.onb} />
      <EmptyState icon={FileText} title={t.partner.onb.docsSoonTitle} body={t.partner.onb.docsSoonBody} />
    </div>
  );
}
