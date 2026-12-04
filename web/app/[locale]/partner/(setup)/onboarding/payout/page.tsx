import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { editableApplication } from "@/lib/mechanics/partner-routing";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { PayoutStep } from "@/components/partner/payout-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.payout };
}

/** Registration step 4: UPI ID or bank account, optional (P3-T03, FR-M-03). */
export default async function OnboardingPayoutPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const application = await editableApplication(locale);
  const last4 = application.bankAccountNumberLast4;
  return (
    <div className="space-y-6">
      <OnboardingHeader step="payout" backHref={`/${locale}/partner/onboarding/documents`} t={t.partner.onb} />
      <PayoutStep
        locale={locale}
        initial={{
          upiId: application.upiId,
          bank: last4 ? { name: application.bankAccountName, last4, ifsc: application.bankIfsc } : null,
        }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}
