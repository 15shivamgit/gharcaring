import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listPlanServices } from "@/lib/data/plans";
import { EMPTY_PLAN_FORM } from "@/lib/plans/form";
import { PlanForm } from "@/components/admin/plan-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pln.newTitle} · ${t.admin.title}` };
}

/** Add an AMC plan (P9-T07, 06 §18.1). */
export default async function AdminPlanNewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("plan.manage", locale);
  const services = await listPlanServices(session.actor);
  const p = t.admin.pln;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/plans`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>
      <h1 className="text-2xl font-bold">{p.newTitle}</h1>
      <PlanForm
        id={null}
        initial={EMPTY_PLAN_FORM}
        services={services.map((s) => ({ id: s.id, name: locale === "hi" ? s.nameHi : s.nameEn }))}
        locale={locale}
        t={p}
        te={t.errors}
      />
    </div>
  );
}
