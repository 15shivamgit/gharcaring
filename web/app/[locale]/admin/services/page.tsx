import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listAllCategories } from "@/lib/data/catalog";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.svc.title} · ${t.admin.title}` };
}

/** Staff service list (P2-T11, 09 §6.4): every service, hidden ones included, in display order. */
export default async function AdminServicesPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("catalog.edit", locale);
  const services = await listAllCategories(session.actor);
  const s = t.admin.svc;
  const base = `/${locale}/admin/services`;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <Link
          href={`${base}/new`}
          className={buttonVariants({ size: "sm" })}
        >
          <Plus aria-hidden="true" />
          {s.newService}
        </Link>
      </div>
      <p className="text-sm text-ink-muted">{s.intro}</p>

      {services.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted">{s.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-190 text-left text-sm" data-testid="admin-services">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{s.colService}</th>
                <th scope="col" className="px-4 py-3 text-right">{s.colFee}</th>
                <th scope="col" className="px-4 py-3 text-right">{s.colIssues}</th>
                <th scope="col" className="px-4 py-3 text-right">{s.colRates}</th>
                <th scope="col" className="px-4 py-3">{s.colStatus}</th>
                <th scope="col" className="px-4 py-3 text-right">{s.colOrder}</th>
                <th scope="col" className="px-4 py-3"><span className="sr-only">{s.edit}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {services.map((c) => (
                <tr key={c.id} className="hover:bg-navy-50/60">
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-3">
                      <ServiceIcon icon={c.icon} className="size-10 shrink-0" />
                      <span>
                        <span className="block font-semibold">{locale === "hi" ? c.nameHi : c.nameEn}</span>
                        <span className="text-xs text-ink-muted">/{c.slug}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(c.inspectionFeePaise, locale)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.commonIssues.length}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.rateCard.length}</td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap gap-1 text-xs font-semibold">
                      {c.isActive ? (
                        <span className="rounded-full bg-green-50 px-2 py-0.5 text-green-700">{s.active}</span>
                      ) : (
                        <span className="rounded-full bg-navy-50 px-2 py-0.5 text-ink-muted">{s.hidden}</span>
                      )}
                      {c.isFeatured ? (
                        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">
                          {s.featured}
                          {(locale === "hi" ? c.featuredLabelHi : c.featuredLabelEn) ? `: ${locale === "hi" ? c.featuredLabelHi : c.featuredLabelEn}` : ""}
                        </span>
                      ) : null}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{c.sortOrder}</td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`${base}/${c.id}`} className="font-semibold text-navy-700 hover:underline" aria-label={`${s.edit} ${c.nameEn}`}>
                      {s.edit}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
