import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { getPlanForAdmin, listPlanServices } from "@/lib/data/plans";
import { planToForm } from "@/lib/plans/form";
import { isAppError } from "@/lib/errors";
import { PlanForm } from "@/components/admin/plan-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pln.title} · ${t.admin.title}` };
}

/** Edit one AMC plan (P9-T07, 06 §18.1). */
export default async function AdminPlanEditPage({ params, searchParams }: PageProps<"/[locale]/admin/plans/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("plan.manage", locale);
  let plan;
  try {
    plan = await getPlanForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const services = await listPlanServices(session.actor);
  const p = t.admin.pln;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/plans`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(p.editTitle, { name: locale === "hi" ? plan.nameHi : plan.nameEn })}</h1>
      {query.saved === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {p.saved}
        </p>
      ) : null}
      <PlanForm
        id={plan.id}
        initial={planToForm(plan)}
        services={services.map((s) => ({ id: s.id, name: locale === "hi" ? s.nameHi : s.nameEn }))}
        locale={locale}
        t={p}
        te={t.errors}
      />
    </div>
  );
}
