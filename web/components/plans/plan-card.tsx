import { CalendarCheck } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { ActivePlan } from "@/lib/data/plans";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { planName } from "@/lib/plans/view";

/** One plan on sale (P9-T08, 06 §18.2): name, service, what you get, visits · months, price, and an action. */
export function PlanCard({ plan, locale, t, action }: { plan: ActivePlan; locale: Locale; t: Messages["plans"]; action: React.ReactNode }) {
  const summary = locale === "hi" ? plan.summaryHi : plan.summaryEn;
  return (
    <article className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-plan-card={plan.id}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700">
          <CalendarCheck aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="font-semibold">{planName(plan, locale)}</h3>
          <p className="text-sm text-ink-muted">{locale === "hi" ? plan.serviceHi : plan.serviceEn}</p>
        </div>
      </div>
      {summary ? <p className="text-sm">{summary}</p> : null}
      <p className="text-sm text-ink-muted">{fmt(t.visitsMonths, { visits: plan.visits, months: plan.months })}</p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <p className="text-lg font-bold tabular-nums">{fmt(t.priceOnce, { amount: formatINR(plan.pricePaise, locale) })}</p>
        {action}
      </div>
    </article>
  );
}
