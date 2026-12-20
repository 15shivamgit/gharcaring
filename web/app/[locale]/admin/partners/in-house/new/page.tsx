import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listActiveStores } from "@/lib/data/stores";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { buttonVariants } from "@/components/ui/button";
import { InHouseForm } from "@/components/admin/in-house-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ih.title} · ${t.admin.title}` };
}

/**
 * Add an in-house technician (P3-T15, ADR-028, 08-screens §1.5): salaried, approved at once, no
 * documents or payout details. Works on a phone. `?store=` preselects the store.
 */
export default async function AdminInHouseNewPage({ searchParams }: PageProps<"/[locale]/admin/partners/in-house/new">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  await requirePermission("partner.approve", locale); // session first: keeps the build away from the DB
  const [stores, catalog] = await Promise.all([listActiveStores(), getCatalog()]);
  const ih = t.admin.ih;
  const wanted = typeof query.store === "string" ? query.store : null;

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link href={`/${locale}/admin/partners`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {ih.back}
      </Link>
      <h1 className="text-2xl font-bold">{ih.title}</h1>
      <p className="text-ink-muted">{ih.intro}</p>
      {stores.length === 0 ? (
        <div className="space-y-3 rounded-(--radius-lg) border-2 border-dashed border-border bg-surface p-5" data-testid="no-store">
          <p className="font-semibold">{ih.noStore}</p>
          <Link href={`/${locale}/admin/stores/new`} className={buttonVariants({ size: "sm" })}>
            <Plus aria-hidden="true" />
            {ih.addStore}
          </Link>
        </div>
      ) : (
        <InHouseForm
          locale={locale}
          stores={stores.map((s) => ({ id: s.id, name: s.name, city: s.city }))}
          services={catalog.map((s) => ({ id: s.id, icon: s.icon, name: localized(s.name, locale) }))}
          initialStoreId={stores.some((s) => s.id === wanted) ? wanted : null}
          t={ih}
          ob={t.admin.ob}
          te={t.errors}
        />
      )}
    </div>
  );
}
