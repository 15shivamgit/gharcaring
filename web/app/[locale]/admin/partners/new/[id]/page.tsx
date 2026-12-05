import { redirect } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";
import { hasPayoutDetails, resumeStep } from "@/lib/mechanics/application";
import { assistedApplication } from "@/lib/mechanics/assisted-routing";
import { assistedWizard } from "@/lib/mechanics/wizard";

/** Opens the registration steps for this mechanic at the first one with something missing (P3-T14). */
export default async function AssistedOnboardingIndexPage({ params }: PageProps<"/[locale]/admin/partners/new/[id]">) {
  const [{ id }, locale] = await Promise.all([params, getLocale()]);
  const application = await assistedApplication(locale, id);
  redirect(`${assistedWizard(locale, id).base}/${resumeStep(application.missing, hasPayoutDetails(application))}`);
}
