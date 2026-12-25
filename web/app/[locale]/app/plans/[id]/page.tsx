import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getOwnPlan } from "@/lib/data/plans";
import { getActivePlans } from "@/lib/plans/cached";
import { isAppError } from "@/lib/errors";
import { customerPlanView, planReceiptNo, visitsLeft } from "@/lib/plans/purchase";
import { addressLine, planDay, planName } from "@/lib/plans/view";
import { formatDateTimeIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { ButtonLink } from "@/components/shared/button-link";
import { PlanStateChip } from "@/components/plans/plan-state-chip";
import { BookPlanVisit } from "@/components/plans/book-plan-visit";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.plans.receiptTitle };
}

/** A bought plan's receipt (P9-T08, 06 §18.2); a purchase not paid yet says so, with Try again. */
export default async function PlanReceiptPage({ params, searchParams }: PageProps<"/[locale]/app/plans/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  let row;
  try {
    row = await getOwnPlan(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const { plan } = row;
  const p = t.plans;
  const view = customerPlanView(plan, todayIST());
  // P9-T10 (06 §18.4): an ended plan is renewed by buying it again, while it is on sale.
  const buyAgain = view === "ended" && (await getActivePlans()).some((a) => a.id === plan.planId);
  const receiptNo = planReceiptNo(plan.id);
  const lines: [string, string][] = [
    [p.receiptNo, receiptNo],
    [p.plan, planName(plan, locale)],
    [p.service, locale === "hi" ? row.serviceHi : row.serviceEn],
    [p.home, `${row.addressLabel} · ${addressLine({ line: row.addressLine, area: row.addressArea, city: row.addressCity })}`],
    // A refund-due purchase never started: no visits to show.
    ...(view === "refund_due" ? [] : [[p.visits, fmt(p.visitsLeft, { left: visitsLeft(plan), visits: plan.visits })] as [string, string]]),
    ...(plan.startsOn && plan.endsOn ? [[p.valid, fmt(p.validRange, { from: planDay(plan.startsOn, locale), until: planDay(plan.endsOn, locale) })] as [string, string]] : []),
    [p.amount, formatINR(plan.pricePaise, locale)],
    [p.paidBy, p.methods[plan.method]],
    ...(plan.paidAt ? [[p.paidOn, formatDateTimeIST(plan.paidAt, locale)] as [string, string]] : []),
  ];

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/app/plans`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{p.receiptTitle}</h1>
        <PlanStateChip view={view} label={p.states[view]} />
      </div>

      {query.bought === "1" && view === "active" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
          {p.bought}
        </p>
      ) : null}

      {view === "refund_due" ? (
        <p role="status" className="rounded-md bg-orange-50 p-3 text-sm font-semibold text-orange-700" data-testid="plan-refund-due">
          {p.refundDueBody}
        </p>
      ) : null}

      {view === "pending" ? (
        <div className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
          <p className="text-sm">{p.pendingBody}</p>
          <p className="text-sm">
            {p.receiptNo}: <span className="font-semibold tabular-nums">{receiptNo}</span>
          </p>
          <ButtonLink href={`/${locale}/app/plans/buy/${plan.planId}`} variant="cta" size="sm" prefetch={false}>
            {p.tryAgain}
          </ButtonLink>
        </div>
      ) : (
        // From lg: the receipt on the left, what to do next on the right.
        <div className="space-y-5 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6 lg:space-y-0">
          <dl className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface" data-testid="plan-receipt">
            {lines.map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <dt className="text-ink-muted">{label}</dt>
                <dd className="text-right font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="space-y-5">
            {view === "active" ? <p className="text-sm">{p.howToUse}</p> : null}
            {buyAgain ? (
              <div className="space-y-3" data-testid="plan-ended">
                <p className="text-sm">{p.endedBody}</p>
                <ButtonLink href={`/${locale}/app/plans/buy/${plan.planId}`} variant="cta" prefetch={false} data-testid="plan-buy-again">
                  {p.buyAgain}
                </ButtonLink>
              </div>
            ) : null}
            {/* P9-T09 (06 §18.3): while a visit is left. */}
            {view === "active" && visitsLeft(plan) > 0 ? (
              <BookPlanVisit href={`/${locale}/app/book/${row.serviceSlug}`} service={row.serviceSlug} addressId={plan.addressId} label={p.bookVisit} />
            ) : null}
            <p className="text-xs text-ink-muted">{p.notTaxInvoice}</p>
          </div>
        </div>
      )}
    </div>
  );
}
