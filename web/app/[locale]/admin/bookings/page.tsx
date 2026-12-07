import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { Can } from "@/components/admin/can";
import { maskPhone } from "@/lib/auth/phone";
import { listBookingCitiesForAdmin, listBookingsForAdmin, type AdminBookingFilters } from "@/lib/data/bookings";
import { listAllCategories } from "@/lib/data/catalog";
import { bookingSources, bookingStatuses, type BookingSource, type BookingStatus } from "@/lib/db/schema/enums";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { StatusChip } from "@/components/shared/status-chip";
import { Button, buttonVariants } from "@/components/ui/button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.bk.title} · ${t.admin.title}` };
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

/**
 * Staff bookings table (P2-T10, 09-module-admin-console §6.1). Filters are a plain GET form, so the
 * URL is shareable and it works without JavaScript; 25 rows per page, newest first.
 */
export default async function AdminBookingsPage({ searchParams }: PageProps<"/[locale]/admin/bookings">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.view", locale);
  const status = one(query.status);
  const source = one(query.source);
  const filters: AdminBookingFilters = {
    status: bookingStatuses.includes(status as BookingStatus) ? (status as BookingStatus) : undefined,
    city: one(query.city) || undefined,
    categoryId: one(query.service) || undefined,
    source: bookingSources.includes(source as BookingSource) ? (source as BookingSource) : undefined,
    dateFrom: one(query.from) || undefined,
    dateTo: one(query.to) || undefined,
    q: one(query.q) || undefined,
    page: Number(one(query.page)) || 1,
  };
  const [{ items, total, page, pageSize }, cities, categories] = await Promise.all([
    listBookingsForAdmin(session.actor, filters),
    listBookingCitiesForAdmin(session.actor),
    listAllCategories(session.actor),
  ]);
  const b = t.admin.bk;
  const base = `/${locale}/admin/bookings`;

  const pageHref = (n: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ status, city: filters.city, service: filters.categoryId, source: filters.source, from: filters.dateFrom, to: filters.dateTo, q: filters.q })) {
      if (value) params.set(key, value);
    }
    if (n > 1) params.set("page", String(n));
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{b.title}</h1>
        <Can permission="booking.create_assisted">
          <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
            <Plus aria-hidden="true" />
            {b.newBooking}
          </Link>
        </Can>
      </div>

      <form method="get" action={base} aria-label={b.filtersLabel} className="grid gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="space-y-1 text-sm font-medium lg:col-span-2">
          <span>{b.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-subtle" />
            <input type="search" name="q" defaultValue={filters.q} placeholder={b.searchPlaceholder} className={`${inputClass} pl-10`} />
          </span>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{b.status}</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {bookingStatuses.map((s) => (
              <option key={s} value={s}>
                {t.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{b.city}</span>
          <select name="city" defaultValue={filters.city ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium lg:col-span-2">
          <span>{b.service}</span>
          <select name="service" defaultValue={filters.categoryId ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {locale === "hi" ? c.nameHi : c.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{b.source}</span>
          <select name="source" defaultValue={filters.source ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {bookingSources.map((src) => (
              <option key={src} value={src}>
                {b.sources[src]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{b.from}</span>
          <input type="date" name="from" defaultValue={filters.dateFrom} className={inputClass} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{b.to}</span>
          <input type="date" name="to" defaultValue={filters.dateTo} className={inputClass} />
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3 lg:justify-end">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {b.clear}
          </Link>
          <Button type="submit">{b.apply}</Button>
        </div>
      </form>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted">{b.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-240 text-left text-sm" data-testid="admin-bookings">
            <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3">{b.colCode}</th>
                <th scope="col" className="px-4 py-3">{b.colCustomer}</th>
                <th scope="col" className="px-4 py-3">{b.colService}</th>
                <th scope="col" className="px-4 py-3">{b.colWhen}</th>
                <th scope="col" className="px-4 py-3">{b.colStatus}</th>
                <th scope="col" className="px-4 py-3">{b.colMechanic}</th>
                <th scope="col" className="px-4 py-3">{b.colSource}</th>
                <th scope="col" className="px-4 py-3 text-right">{b.colAmount}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((r) => (
                <tr key={r.id} className="hover:bg-navy-50/60">
                  <td className="px-4 py-3">
                    <Link href={`${base}/${r.id}`} className="font-semibold text-navy-700 tabular-nums hover:underline">
                      {r.code}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block font-medium">{r.customerName ?? "—"}</span>
                    <span className="text-xs text-ink-muted tabular-nums">{maskPhone(r.customerPhone)}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block">{locale === "hi" ? r.category.nameHi : r.category.nameEn}</span>
                    <span className="text-xs text-ink-muted">{r.city}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="block">{formatDayIST(r.scheduledDate, locale)}</span>
                    <span className="text-xs text-ink-muted">{t.slots[r.timeSlot]}</span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip status={r.status} label={t.status[r.status]} />
                  </td>
                  <td className="px-4 py-3">{r.mechanicId ? (r.mechanicName ?? "—") : <span className="text-ink-subtle">{b.unassigned}</span>}</td>
                  <td className="px-4 py-3">{b.sources[r.source]}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatINR(r.totalDuePaise, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 ? (
        <nav className="flex items-center justify-between gap-3 text-sm" aria-label={b.title}>
          <span className="text-ink-muted" data-testid="admin-bookings-count">
            {fmt(b.showing, { from: first, to: last, total })}
          </span>
          <span className="flex gap-4 font-semibold">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className="text-navy-700 hover:underline">
                ← {b.prev}
              </Link>
            ) : null}
            {last < total ? (
              <Link href={pageHref(page + 1)} className="text-navy-700 hover:underline">
                {b.next} →
              </Link>
            ) : null}
          </span>
        </nav>
      ) : null}
    </div>
  );
}
