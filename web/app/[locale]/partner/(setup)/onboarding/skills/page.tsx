import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { listActiveAreas } from "@/lib/data/areas";
import { editableApplication } from "@/lib/mechanics/partner-routing";
import { OnboardingHeader } from "@/components/partner/onboarding-header";
import { SkillsStep } from "@/components/partner/skills-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.onb.steps.skills };
}

/** Registration step 2: skills, base city, travel radius (P3-T02). */
export default async function OnboardingSkillsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  // Session first: it makes the page dynamic, so the build never runs the DB reads below.
  const application = await editableApplication(locale);
  const [catalog, areas] = await Promise.all([getCatalog(), listActiveAreas()]);
  return (
    <div className="space-y-6">
      <OnboardingHeader step="skills" backHref={`/${locale}/partner/onboarding/personal`} t={t.partner.onb} />
      <SkillsStep
        locale={locale}
        services={catalog.map((s) => ({ id: s.id, icon: s.icon, name: localized(s.name, locale) }))}
        cities={[...new Set(areas.map((a) => a.city))]}
        initial={{ categoryIds: application.skills.map((s) => s.categoryId), baseCity: application.baseCity, serviceRadiusKm: application.serviceRadiusKm }}
        t={t.partner.onb}
        te={t.errors}
      />
    </div>
  );
}
