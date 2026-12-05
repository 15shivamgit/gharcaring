import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { assistedApplication } from "@/lib/mechanics/assisted-routing";
import { assistedWizard } from "@/lib/mechanics/wizard";
import { DocumentsScreen } from "@/components/partner/onboarding-screens";
import { AssistedFrame } from "@/components/admin/assisted-frame";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ob.title} · ${t.admin.title}` };
}

/** The partner wizard's documents screen, filled in by staff for the mechanic (P3-T14). */
export default async function AssistedDocumentsPage({ params }: PageProps<"/[locale]/admin/partners/new/[id]/documents">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const application = await assistedApplication(locale, id);
  return (
    <AssistedFrame application={application} locale={locale} t={t}>
      <DocumentsScreen application={application} target={assistedWizard(locale, id)} locale={locale} t={t} />
    </AssistedFrame>
  );
}
