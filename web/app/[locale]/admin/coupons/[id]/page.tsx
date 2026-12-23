import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { getCouponForAdmin, listCouponServices } from "@/lib/data/coupons";
import { couponToForm } from "@/lib/coupons/form";
import { isAppError } from "@/lib/errors";
import { formatINR } from "@/lib/utils/money";
import { formatDateIST } from "@/lib/utils/dates";
import { CouponForm } from "@/components/admin/coupon-form";
import { StatusChip } from "@/components/shared/status-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cpn.title} · ${t.admin.title}` };
}

/** Edit one coupon and see the bookings that used it (P9-T01, 06 §17.1). */
export default async function AdminCouponEditPage({ params, searchParams }: PageProps<"/[locale]/admin/coupons/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("coupon.manage", locale);
  let coupon;
  try {
    coupon = await getCouponForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const services = await listCouponServices(session.actor);
  const c = t.admin.cpn;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/coupons`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(c.editTitle, { code: coupon.code })}</h1>
      {query.saved === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {c.saved}
        </p>
      ) : null}
      <CouponForm
        id={coupon.id}
        initial={couponToForm(coupon)}
        services={services.map((s) => ({ id: s.id, name: locale === "hi" ? s.nameHi : s.nameEn }))}
        codeLocked={coupon.recent.length > 0}
        locale={locale}
        t={c}
        te={t.errors}
      />

      <section aria-labelledby="coupon-bookings" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <h2 id="coupon-bookings" className="font-semibold">
          {fmt(c.recentTitle, { uses: coupon.uses })}
        </h2>
        {coupon.recent.length === 0 ? (
          <p className="text-sm text-ink-muted">{c.noRecent}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="coupon-bookings">
            {coupon.recent.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/${locale}/admin/bookings/${b.id}`} className="font-semibold text-navy-700 hover:underline">
                    {b.code}
                  </Link>
                  <span className="ml-2 text-xs text-ink-muted">{formatDateIST(b.createdAt, locale)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">−{formatINR(b.discountPaise, locale)}</span>
                  <StatusChip status={b.status} label={t.status[b.status]} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
