import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, ChevronRight } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { listOwnPlans } from "@/lib/data/plans";
import { getActivePlans } from "@/lib/plans/cached";
import { customerPlanView, visitsLeft } from "@/lib/plans/purchase";
import { planDay, planName } from "@/lib/plans/view";
import { todayIST } from "@/lib/utils/dates";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";
import { PlanCard } from "@/components/plans/plan-card";
import { PlanStateChip } from "@/components/plans/plan-state-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plans.title };
}

/** Care plans (P9-T08, 06 §18.2, 08): the customer's own plans, then the plans they can buy. */
export default async function CustomerPlansPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const [mine, onSale] = await Promise.all([listOwnPlans(session.actor), getActivePlans()]);
  const p = t.plans;
  const today = todayIST();
  const base = `/${locale}/app/plans`;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <p className="text-sm text-ink-muted">{p.intro}</p>
      </div>

      {mine.length > 0 ? (
        <section aria-labelledby="my-plans" className="space-y-3">
          <h2 id="my-plans" className="text-lg font-semibold">
            {p.mineTitle}
          </h2>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="my-plans">
            {mine.map(({ plan, serviceEn, serviceHi, addressLabel }) => {
              const view = customerPlanView(plan, today);
              return (
                <li key={plan.id}>
                  <Link href={`${base}/${plan.id}`} className="flex h-full items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 hover:border-navy-700" data-my-plan={plan.id}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{planName(plan, locale)}</span>
                        <PlanStateChip view={view} label={p.states[view]} />
                      </div>
                      <p className="text-sm text-ink-muted">
                        {locale === "hi" ? serviceHi : serviceEn} · {addressLabel}
                      </p>
                      {view === "active" ? (
                        <p className="text-sm">
                          {fmt(p.visitsLeft, { left: visitsLeft(plan), visits: plan.visits })} · {fmt(p.validTill, { date: planDay(plan.endsOn!, locale) })}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {onSale.length > 0 ? (
        <section aria-labelledby="plans-on-sale" className="space-y-3">
          <h2 id="plans-on-sale" className="text-lg font-semibold">
            {p.buyTitle}
          </h2>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="plans-on-sale">
            {onSale.map((plan) => (
              <li key={plan.id}>
                <PlanCard
                  plan={plan}
                  locale={locale}
                  t={p}
                  action={
                    <ButtonLink href={`${base}/buy/${plan.id}`} variant="cta" size="sm" prefetch={false}>
                      {p.buy}
                    </ButtonLink>
                  }
                />
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-muted">{p.howToUse}</p>
        </section>
      ) : mine.length === 0 ? (
        <EmptyState icon={CalendarCheck} title={p.title} body={p.none} />
      ) : null}
    </div>
  );
}
