import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getActivePlans } from "@/lib/plans/cached";
import { seoAlternates } from "@/lib/seo/alternates";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";
import { PlanCard } from "@/components/plans/plan-card";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return { title: t.plans.metaTitle, description: t.plans.metaDescription, alternates: seoAlternates(locale, "/plans") };
}

/**
 * Care plans for everyone (P9-T08, 06 §18.2, 08 §1.1): the plans on sale, each with "Buy in the
 * app" (sign-in first). Static like /services: the list is cached under the `plans` tag.
 */
export default async function PublicPlansPage() {
  const [plans, t, locale] = await Promise.all([getActivePlans(), getDictionary(), getLocale()]);
  const p = t.plans;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 md:px-6 md:py-10">
      <div className="flex max-w-2xl flex-col gap-2">
        <p className="text-xs font-semibold tracking-wider text-orange-700 uppercase">{p.publicEyebrow}</p>
        <h1 className="font-heading text-[2rem] leading-tight font-extrabold tracking-tight text-balance md:text-5xl">{p.publicTitle}</h1>
        <p className="text-pretty text-ink-muted md:text-lg">{p.publicIntro}</p>
      </div>
      {plans.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={p.comingSoon}
          body={p.comingSoonBody}
          action={
            <ButtonLink href={`/${locale}/services`} variant="cta">
              {p.seeServices}
            </ButtonLink>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="public-plans">
          {plans.map((plan) => (
            <li key={plan.id}>
              <PlanCard
                plan={plan}
                locale={locale}
                t={p}
                action={
                  <ButtonLink href={`/${locale}/app/plans/buy/${plan.id}`} variant="cta" size="sm" prefetch={false}>
                    {p.publicBuy}
                  </ButtonLink>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
