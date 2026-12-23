import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listCouponServices } from "@/lib/data/coupons";
import { EMPTY_COUPON_FORM } from "@/lib/coupons/form";
import { CouponForm } from "@/components/admin/coupon-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cpn.newTitle} · ${t.admin.title}` };
}

/** Add a coupon (P9-T01, 06 §17.1). */
export default async function AdminCouponNewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("coupon.manage", locale);
  const services = await listCouponServices(session.actor);
  const c = t.admin.cpn;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/coupons`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.back}
      </Link>
      <h1 className="text-2xl font-bold">{c.newTitle}</h1>
      <CouponForm
        id={null}
        initial={EMPTY_COUPON_FORM}
        services={services.map((s) => ({ id: s.id, name: locale === "hi" ? s.nameHi : s.nameEn }))}
        locale={locale}
        t={c}
        te={t.errors}
      />
    </div>
  );
}
