import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin, Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { listOwnAddresses } from "@/lib/data/addresses";
import { getActivePlans } from "@/lib/plans/cached";
import { addressLine, planName } from "@/lib/plans/view";
import { formatINR } from "@/lib/utils/money";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";
import { PlanCard } from "@/components/plans/plan-card";
import { BuyPlan } from "@/components/plans/buy-plan";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plans.title };
}

/** Buy a plan (P9-T08, 06 §18.2): the plan, which home it is for, Pay ₹X (Razorpay Checkout). */
export default async function BuyPlanPage({ params }: PageProps<"/[locale]/app/plans/buy/[planId]">) {
  const [{ planId }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const [onSale, addresses] = await Promise.all([getActivePlans(), listOwnAddresses(session.actor)]);
  const plan = onSale.find((x) => x.id === planId);
  if (!plan) notFound();
  const p = t.plans;
  const here = `/${locale}/app/plans/buy/${plan.id}`;

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/app/plans`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(p.buyPageTitle, { name: planName(plan, locale) })}</h1>
      {/* From lg: the plan on the left, choosing the home and paying on the right. */}
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div>
          <PlanCard plan={plan} locale={locale} t={p} action={null} />
        </div>
        {addresses.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title={p.whichHome}
            body={p.noAddress}
            action={
              <ButtonLink href={`/${locale}/app/addresses/new?next=${encodeURIComponent(here)}`} variant="cta" prefetch={false}>
                <Plus aria-hidden="true" />
                {p.addAddress}
              </ButtonLink>
            }
          />
        ) : (
          <BuyPlan
            planId={plan.id}
            planName={planName(plan, locale)}
            amount={formatINR(plan.pricePaise, locale)}
            addresses={addresses.map((a) => ({ id: a.id, label: a.label, line: addressLine({ line: a.line1, area: a.area, city: a.city }) }))}
            locale={locale}
            t={p}
            te={t.errors}
          />
        )}
      </div>
    </div>
  );
}
