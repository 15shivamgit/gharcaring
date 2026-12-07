import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listStoresForAdmin } from "@/lib/data/stores";
import { hoursLines } from "@/lib/stores/hours";
import { formatPhoneDisplay } from "@/lib/support/links";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.st.title} · ${t.admin.title}` };
}

/** Staff store list (P3-T15, ADR-028, 09 §6.4): every store, inactive ones included. */
export default async function AdminStoresPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  const stores = await listStoresForAdmin(session.actor);
  const s = t.admin.st;
  const base = `/${locale}/admin/stores`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" />
          {s.add}
        </Link>
      </div>
      <p className="text-sm text-ink-muted">{s.intro}</p>

      {stores.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="stores-empty">
          {s.empty}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-190 text-left text-sm" data-testid="admin-stores">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{s.colStore}</th>
                <th scope="col" className="px-4 py-3">{s.colPhone}</th>
                <th scope="col" className="px-4 py-3">{s.colHours}</th>
                <th scope="col" className="px-4 py-3 text-right">{s.colTechs}</th>
                <th scope="col" className="px-4 py-3">{s.colStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {stores.map((store) => {
                const [time, days] = hoursLines(store.openingHours, locale, s, t.common.weekdays);
                return (
                  <tr key={store.id} className="hover:bg-navy-50/60">
                    <td className="px-4 py-3">
                      <Link href={`${base}/${store.id}`} className="block font-semibold text-navy-700 hover:underline">
                        {store.name}
                      </Link>
                      <span className="text-xs text-ink-muted">
                        {store.city} · {store.address}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{store.phone ? formatPhoneDisplay(store.phone) : "—"}</td>
                    <td className="px-4 py-3">
                      <span className="block whitespace-nowrap">{time}</span>
                      <span className="text-xs text-ink-muted">{days}</span>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{store.technicians}</td>
                    <td className="px-4 py-3">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", store.isActive ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted")}>
                        {store.isActive ? s.active : s.inactive}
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
