import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listCouponsForAdmin } from "@/lib/data/coupons";
import { couponDatesText, couponValueText } from "@/lib/coupons/display";
import { todayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cpn.title} · ${t.admin.title}` };
}

/** Admin → Coupons (P9-T01, 06 §17.1): every staff coupon, newest first, with its uses. */
export default async function AdminCouponsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("coupon.manage", locale);
  const rows = await listCouponsForAdmin(session.actor);
  const c = t.admin.cpn;
  const base = `/${locale}/admin/coupons`;
  const today = todayIST();

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{c.title}</h1>
        <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" />
          {c.add}
        </Link>
      </div>
      <p className="text-sm text-ink-muted">{c.intro}</p>

      {rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="coupons-empty">
          {c.empty}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-190 text-left text-sm" data-testid="admin-coupons">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{c.colCode}</th>
                <th scope="col" className="px-4 py-3">{c.colDiscount}</th>
                <th scope="col" className="px-4 py-3">{c.colValid}</th>
                <th scope="col" className="px-4 py-3 text-right">{c.colUses}</th>
                <th scope="col" className="px-4 py-3">{c.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => {
                const expired = row.validUntil != null && row.validUntil < today;
                const live = row.active && !expired;
                return (
                  <tr key={row.id} className="hover:bg-navy-50/60">
                    <td className="px-4 py-3">
                      <Link href={`${base}/${row.id}`} className="block font-mono font-semibold tracking-wide text-navy-700 hover:underline">
                        {row.code}
                      </Link>
                      {row.note ? <span className="text-xs text-ink-muted">{row.note}</span> : null}
                    </td>
                    <td className="px-4 py-3">
                      <span className="block">{couponValueText(row, locale, c)}</span>
                      <span className="text-xs text-ink-muted">
                        {row.categoryIds.length === 0 ? c.allServicesShort : fmt(c.someServices, { n: row.categoryIds.length })}
                        {row.firstBookingOnly ? ` · ${c.firstBadge}` : ""}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{couponDatesText(row, locale, c)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{row.maxUses == null ? row.uses : fmt(c.usesOf, { uses: row.uses, max: row.maxUses })}</td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", live ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted")}>
                        {expired ? c.expired : row.active ? c.active : c.inactive}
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
