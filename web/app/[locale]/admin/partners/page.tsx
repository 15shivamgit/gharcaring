import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { Can } from "@/components/admin/can";
import { maskPhone } from "@/lib/auth/phone";
import { ADMIN_PARTNER_TABS, listPartnersForAdmin, type AdminPartnerRow, type AdminPartnerTab } from "@/lib/data/mechanics";
import { employmentTypes, type EmploymentType } from "@/lib/db/schema/enums";
import { formatDateIST } from "@/lib/utils/dates";
import { waitedFor } from "@/lib/utils/durations";
import { cn } from "@/lib/utils/cn";
import { Button, buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pt.title} · ${t.admin.title}` };
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

/** URL name of each tab (`?tab=`); applications is the default. */
const TAB_PARAM: Record<AdminPartnerTab, string> = {
  pending_review: "applications",
  approved: "approved",
  rejected: "rejected",
  suspended: "suspended",
};

/**
 * Staff partners table (P3-T05, FR-D-05, 08-screens §1.5): a tab per status with counts, search
 * by name or mobile, 25 rows a page. Applications are a queue, oldest first. A type filter
 * shows partners or in-house technicians only (P3-T15, `?type=`).
 */
export default async function AdminPartnersPage({ searchParams }: PageProps<"/[locale]/admin/partners">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("partner.view", locale);
  const tabParam = one(query.tab);
  const status = ADMIN_PARTNER_TABS.find((s) => TAB_PARAM[s] === tabParam) ?? "pending_review";
  const q = one(query.q)?.trim() || undefined;
  const type = employmentTypes.find((e) => e === one(query.type));
  const { items, total, page, pageSize, counts } = await listPartnersForAdmin(session.actor, { status, type, q, page: Number(one(query.page)) || 1 });
  const p = t.admin.pt;
  const b = t.admin.bk;
  const base = `/${locale}/admin/partners`;
  const now = new Date().getTime(); // same as the dashboard: a fresh server render per request

  const href = ({ tab = status, search = q, kind = type, n = 1 }: { tab?: AdminPartnerTab; search?: string; kind?: EmploymentType | null; n?: number }) => {
    const params = new URLSearchParams();
    if (tab !== "pending_review") params.set("tab", TAB_PARAM[tab]);
    if (kind) params.set("type", kind);
    if (search) params.set("q", search);
    if (n > 1) params.set("page", String(n));
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  const lastColumn: Record<AdminPartnerTab, string> = {
    pending_review: p.colApplied,
    approved: p.colOnline,
    rejected: p.colRejectedOn,
    suspended: p.colSuspendedOn,
  };
  const lastCell = (r: AdminPartnerRow) => {
    if (status === "pending_review") {
      return r.submittedAt ? (
        <>
          <span className="block">{formatDateIST(r.submittedAt, locale)}</span>
          <span className="text-xs font-semibold text-amber-800">{fmt(t.admin.dash.waiting, { duration: waitedFor(now - r.submittedAt.getTime(), t.admin.dash) })}</span>
        </>
      ) : (
        "—"
      );
    }
    if (status === "approved") {
      return (
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", r.isOnline ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted")}>
          {r.isOnline ? p.online : p.offline}
        </span>
      );
    }
    const when = status === "rejected" ? (r.reviewedAt ?? r.updatedAt) : r.updatedAt;
    return formatDateIST(when, locale);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <div className="flex flex-wrap gap-2">
          <Can permission="partner.approve">
            <Link href={`${base}/in-house/new`} className={buttonVariants({ size: "sm", variant: "outline" })}>
              <Plus aria-hidden="true" />
              {p.addInHouse}
            </Link>
          </Can>
          <Can permission="partner.onboard_assisted">
            <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
              <Plus aria-hidden="true" />
              {t.admin.ob.title}
            </Link>
          </Can>
        </div>
      </div>

      <nav aria-label={p.tabsLabel} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1">
        {ADMIN_PARTNER_TABS.map((tab) => {
          const active = tab === status;
          return (
            <Link
              key={tab}
              href={href({ tab, search: undefined })}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold",
                active ? "border-navy-700 text-navy-700" : "border-transparent text-ink-muted hover:text-ink",
              )}
            >
              {p.tabs[tab]}
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs tabular-nums",
                  tab === "pending_review" && counts[tab] > 0 ? "bg-amber-100 text-amber-800" : "bg-navy-50 text-ink-muted",
                )}
                data-testid={`partners-count-${tab}`}
              >
                {counts[tab]}
              </span>
            </Link>
          );
        })}
      </nav>

      <nav aria-label={p.typeLabel} className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium text-ink-muted">{p.typeLabel}:</span>
        {([null, "partner", "in_house"] as const).map((kind) => {
          const active = (type ?? null) === kind;
          return (
            <Link
              key={kind ?? "all"}
              href={href({ kind, n: 1 })}
              aria-current={active ? "true" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 font-semibold",
                active ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:bg-navy-50",
              )}
            >
              {p.types[kind ?? "all"]}
            </Link>
          );
        })}
      </nav>

      <form method="get" action={base} role="search" className="flex flex-wrap items-end gap-2">
        {status !== "pending_review" ? <input type="hidden" name="tab" value={TAB_PARAM[status]} /> : null}
        {type ? <input type="hidden" name="type" value={type} /> : null}
        <label className="min-w-0 flex-1 space-y-1 text-sm font-medium sm:max-w-md">
          <span>{p.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-subtle" />
            <input type="search" name="q" defaultValue={q} placeholder={p.searchPlaceholder} className={`${inputClass} pl-10`} />
          </span>
        </label>
        <Button type="submit">{p.apply}</Button>
        {q ? (
          <Link href={href({ search: undefined })} className="inline-flex h-11 items-center px-3 text-sm font-semibold text-navy-700 hover:underline">
            {p.clear}
          </Link>
        ) : null}
      </form>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="partners-empty">
          {q ? fmt(p.emptySearch, { q }) : p.empty[status]}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-205 text-left text-sm" data-testid="admin-partners">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{p.colPartner}</th>
                <th scope="col" className="px-4 py-3">{p.colCity}</th>
                <th scope="col" className="px-4 py-3">{p.colSkills}</th>
                <th scope="col" className="px-4 py-3">{p.colRating}</th>
                <th scope="col" className="px-4 py-3 text-right">{p.colJobs}</th>
                <th scope="col" className="px-4 py-3">{lastColumn[status]}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((r) => (
                <tr key={r.id} className="hover:bg-navy-50/60">
                  <td className="px-4 py-3">
                    <Link href={`${base}/${r.id}`} className="block font-semibold text-navy-700 hover:underline">
                      {r.fullName ?? "—"}
                    </Link>
                    <span className="text-xs text-ink-muted tabular-nums">{maskPhone(r.phone)}</span>
                    {r.employmentType === "in_house" ? (
                      <span className="ml-2 rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700" data-testid="in-house-chip">
                        {p.inHouse}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className="block">{r.baseCity ?? "—"}</span>
                    {r.experienceYears !== null ? <span className="text-xs text-ink-muted">{fmt(p.experienceYears, { n: r.experienceYears })}</span> : null}
                  </td>
                  <td className="px-4 py-3">{r.skills.map((s) => (locale === "hi" ? s.nameHi : s.nameEn)).join(", ") || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {r.ratingCount > 0 ? fmt(p.rating, { avg: r.ratingAvg.toFixed(1), count: r.ratingCount }) : <span className="text-ink-subtle">{p.noRating}</span>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.jobsCompleted}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{lastCell(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 ? (
        <nav className="flex items-center justify-between gap-3 text-sm" aria-label={p.title}>
          <span className="text-ink-muted" data-testid="admin-partners-count">
            {fmt(b.showing, { from: first, to: last, total })}
          </span>
          <span className="flex gap-4 font-semibold">
            {page > 1 ? (
              <Link href={href({ n: page - 1 })} className="text-navy-700 hover:underline">
                ← {b.prev}
              </Link>
            ) : null}
            {last < total ? (
              <Link href={href({ n: page + 1 })} className="text-navy-700 hover:underline">
                {b.next} →
              </Link>
            ) : null}
          </span>
        </nav>
      ) : null}
    </div>
  );
}
