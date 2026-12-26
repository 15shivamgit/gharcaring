import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listPlansForAdmin, planTotalsForAdmin } from "@/lib/data/plans";
import { planMarginPaise } from "@/lib/plans/rules";
import { NO_SALES, addTotals } from "@/lib/plans/view";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pln.title} · ${t.admin.title}` };
}

/** Admin → Plans (P9-T07, 06 §18.1): every AMC plan in the customers' order, with its margin; P9-T10 totals (06 §18.4). */
export default async function AdminPlansPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("plan.manage", locale);
  const [rows, totals] = await Promise.all([listPlansForAdmin(session.actor), planTotalsForAdmin(session.actor)]);
  const p = t.admin.pln;
  const all = addTotals(Object.values(totals));
  const stats: [string, string, string][] = [
    ["sold", p.totalSold, String(all.sold)],
    ["active", p.totalActive, String(all.active)],
    ["revenue", p.totalRevenue, formatINR(all.revenuePaise, locale)],
  ];
  const base = `/${locale}/admin/plans`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" />
          {p.add}
        </Link>
      </div>
      <p className="text-sm text-ink-muted">{p.intro}</p>

      <dl className="grid grid-cols-3 gap-2 sm:gap-3" data-testid="plan-totals">
        {stats.map(([key, label, value]) => (
          <div key={key} className="min-w-0 rounded-(--radius-lg) border border-border bg-surface p-3 sm:p-4" data-total={key}>
            <dt className="text-sm wrap-break-word text-ink-muted">{label}</dt>
            <dd className="mt-1 text-lg font-bold wrap-break-word tabular-nums sm:text-2xl">{value}</dd>
            {key === "revenue" ? <dd className="text-xs text-ink-muted">{p.revenueNote}</dd> : null}
          </div>
        ))}
      </dl>
      {all.refundDue > 0 ? (
        <p role="status" className="rounded-md bg-orange-50 p-3 text-sm text-orange-700" data-testid="plan-refund-due">
          <span className="font-semibold">{fmt(p.refundDue, { count: all.refundDue })}</span> · {p.refundDueHint}
        </p>
      ) : null}

      {rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="plans-empty">
          {p.empty}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-240 text-left text-sm" data-testid="admin-plans">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{p.colPlan}</th>
                <th scope="col" className="px-4 py-3">{p.colVisits}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colPrice}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colPay}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colMargin}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colSold}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colActive}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colRevenue}</th>
                <th scope="col" className="px-4 py-3">{p.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ plan, serviceEn, serviceHi }) => {
                const own = totals[plan.id] ?? NO_SALES;
                return (
                <tr key={plan.id} className="hover:bg-navy-50/60" data-plan={plan.id}>
                  <td className="px-4 py-3">
                    <Link href={`${base}/${plan.id}`} className="block font-semibold text-navy-700 hover:underline">
                      {locale === "hi" ? plan.nameHi : plan.nameEn}
                    </Link>
                    <span className="text-xs text-ink-muted">{locale === "hi" ? serviceHi : serviceEn}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{fmt(p.visitsMonths, { visits: plan.visits, months: plan.months })}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(plan.pricePaise, locale)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(plan.technicianPayPaise, locale)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmt(p.marginAbout, { amount: formatINR(planMarginPaise(plan), locale) })}</td>
                  <td className="px-4 py-3 text-right tabular-nums" data-col="sold">{own.sold}</td>
                  <td className="px-4 py-3 text-right tabular-nums" data-col="active">{own.active}</td>
                  <td className="px-4 py-3 text-right tabular-nums" data-col="revenue">{formatINR(own.revenuePaise, locale)}</td>
                  <td className="px-4 py-3">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", plan.active ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted")}>
                      {plan.active ? p.active : p.inactive}
                    </span>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
