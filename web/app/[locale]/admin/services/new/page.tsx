import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { EMPTY_SERVICE_FORM } from "@/lib/validation/catalog";
import { ServiceForm } from "@/components/admin/service-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.svc.newTitle} · ${t.admin.title}` };
}

/** Add a service (P2-T11). It starts hidden, so it can be filled in before customers see it. */
export default async function AdminServiceNewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await requirePermission("catalog.edit", locale);
  const s = t.admin.svc;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href={`/${locale}/admin/services`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <h1 className="text-2xl font-bold">{s.newTitle}</h1>
      <ServiceForm id={null} initial={EMPTY_SERVICE_FORM} locale={locale} t={s} te={t.errors} />
    </div>
  );
}
