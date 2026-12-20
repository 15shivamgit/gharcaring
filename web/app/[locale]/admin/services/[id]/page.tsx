import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { getCategoryForAdmin } from "@/lib/data/catalog";
import { categoryToServiceForm } from "@/lib/validation/catalog";
import { isAppError } from "@/lib/errors";
import { ServiceForm } from "@/components/admin/service-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.svc.title} · ${t.admin.title}` };
}

/** Edit one service (P2-T11, 09 §6.4). */
export default async function AdminServiceEditPage({ params, searchParams }: PageProps<"/[locale]/admin/services/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("catalog.edit", locale);
  let service;
  try {
    service = await getCategoryForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const s = t.admin.svc;
  const name = locale === "hi" ? service.nameHi : service.nameEn;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href={`/${locale}/admin/services`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(s.editTitle, { name })}</h1>
      {query.saved === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {s.saved}
        </p>
      ) : null}
      <ServiceForm id={service.id} initial={categoryToServiceForm(service)} locale={locale} t={s} te={t.errors} />
    </div>
  );
}
