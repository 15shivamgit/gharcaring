import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { maskPhone } from "@/lib/auth/phone";
import { getStoreForAdmin, listStoreCities } from "@/lib/data/stores";
import { storeToForm } from "@/lib/stores/form";
import { isAppError } from "@/lib/errors";
import { cn } from "@/lib/utils/cn";
import { StoreForm } from "@/components/admin/store-form";
import { PartnerStatusChip } from "@/components/admin/partner-status-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.st.title} · ${t.admin.title}` };
}

/** Edit one store and see its in-house technicians (P3-T15, 09 §6.4). */
export default async function AdminStoreEditPage({ params, searchParams }: PageProps<"/[locale]/admin/stores/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  let store;
  try {
    store = await getStoreForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const cities = await listStoreCities(session.actor);
  const s = t.admin.st;
  const p = t.admin.pt;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/stores`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(s.editTitle, { name: store.name })}</h1>
      {query.saved === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {s.saved}
        </p>
      ) : null}
      <StoreForm id={store.id} initial={storeToForm(store)} cities={cities} locale={locale} t={s} days={t.common.weekdays} te={t.errors} />

      <section aria-labelledby="store-techs" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="store-techs" className="font-semibold">
            {s.technicians}
          </h2>
          {store.isActive ? (
            <Link href={`/${locale}/admin/partners/in-house/new?store=${store.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
              <Plus aria-hidden="true" className="size-4" />
              {p.addInHouse}
            </Link>
          ) : null}
        </div>
        {store.technicians.length === 0 ? (
          <p className="text-sm text-ink-muted">{s.noTechnicians}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="store-technicians">
            {store.technicians.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <Link href={`/${locale}/admin/partners/${m.id}`} className="font-semibold text-navy-700 hover:underline">
                    {m.fullName ?? maskPhone(m.phone)}
                  </Link>
                  <span className="text-ink-muted tabular-nums"> · {maskPhone(m.phone)}</span>
                </span>
                <span className="flex items-center gap-2">
                  {m.status === "approved" ? (
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", m.isOnline ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted")}>
                      {m.isOnline ? p.online : p.offline}
                    </span>
                  ) : null}
                  <PartnerStatusChip status={m.status} label={p.statuses[m.status]} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
