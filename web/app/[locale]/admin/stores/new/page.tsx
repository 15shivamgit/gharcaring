import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listStoreCities } from "@/lib/data/stores";
import { EMPTY_STORE_FORM } from "@/lib/stores/form";
import { StoreForm } from "@/components/admin/store-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.st.newTitle} · ${t.admin.title}` };
}

/** Add a store (P3-T15). */
export default async function AdminStoreNewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  const cities = await listStoreCities(session.actor);
  const s = t.admin.st;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/stores`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <h1 className="text-2xl font-bold">{s.newTitle}</h1>
      <StoreForm id={null} initial={EMPTY_STORE_FORM} cities={cities} locale={locale} t={s} days={t.common.weekdays} te={t.errors} />
    </div>
  );
}
