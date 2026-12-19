import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listAreasForAdmin } from "@/lib/data/areas";
import { ADMIN_PINCODE_ROWS, listPincodesForAdmin } from "@/lib/data/pincodes";
import { CITIES } from "@/lib/catalog/cities";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "@/components/ui/button";
import { PincodeImport, PincodeSwitch } from "@/components/admin/pincode-admin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ar.title} · ${t.admin.title}` };
}

/** Service areas and the PIN list (P4-T05, 09 §6.4): circles decide booking, PINs only the home-page hint. */
export default async function AdminAreasPage({ searchParams }: PageProps<"/[locale]/admin/areas">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 64) : "";
  const [areas, pins] = await Promise.all([listAreasForAdmin(session.actor), listPincodesForAdmin(session.actor, q)]);
  const a = t.admin.ar;
  const base = `/${locale}/admin/areas`;
  const cityName = (en: string) => CITIES.find((c) => c.en === en)?.[locale] ?? en;
  const chip = (on: boolean) => cn("rounded-full px-2 py-0.5 text-xs font-semibold", on ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted");

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="space-y-4" aria-labelledby="areas-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="areas-title" className="text-2xl font-bold">{a.title}</h1>
          <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
            <Plus aria-hidden="true" />
            {a.add}
          </Link>
        </div>
        <p className="text-sm text-ink-muted">{a.intro}</p>
        {areas.length === 0 ? (
          <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="areas-empty">
            {a.empty}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
            <table className="w-full text-left text-sm" data-testid="admin-areas">
              <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3">{a.colCity}</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">{a.colCentre}</th>
                  <th scope="col" className="px-4 py-3 text-right">{a.colRadius}</th>
                  <th scope="col" className="px-4 py-3">{a.colStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {areas.map((area) => (
                  <tr key={area.id} className="hover:bg-navy-50/60">
                    <td className="px-4 py-3">
                      <Link href={`${base}/${area.id}`} className="font-semibold text-navy-700 hover:underline">
                        {cityName(area.city)}
                      </Link>
                    </td>
                    <td className="hidden px-4 py-3 whitespace-nowrap tabular-nums sm:table-cell">
                      {area.centerLat.toFixed(4)}, {area.centerLng.toFixed(4)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{fmt(a.km, { km: area.radiusKm })}</td>
                    <td className="px-4 py-3">
                      <span className={chip(area.isActive)}>{area.isActive ? a.active : a.inactive}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="pins-title">
        <h2 id="pins-title" className="text-xl font-bold">{a.pinsTitle}</h2>
        <p className="text-sm text-ink-muted">{a.pinsIntro}</p>
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-3">
            <form method="get" className="flex flex-wrap items-end gap-2" role="search">
              <label className="space-y-1 text-sm font-semibold">
                <span>{a.pinSearch}</span>
                <input
                  name="q"
                  defaultValue={q}
                  placeholder={a.pinSearchPlaceholder}
                  className="block h-10 w-56 rounded-md border border-border bg-surface px-3 text-sm font-normal"
                />
              </label>
              <button type="submit" className={buttonVariants({ size: "sm", variant: "outline" })}>
                <Search aria-hidden="true" />
                {a.pinSearchSubmit}
              </button>
            </form>
            <p className="text-sm text-ink-muted" data-testid="pincode-counts">
              {fmt(a.pinCounts, { active: pins.active, total: pins.total })}
            </p>
            {pins.rows.length === 0 ? (
              <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="pincodes-empty">
                {q ? a.pinNoMatch : a.pinEmpty}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
                <table className="w-full text-left text-sm" data-testid="admin-pincodes">
                  <thead className="border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase">
                    <tr>
                      <th scope="col" className="px-3 py-2 sm:px-4">{a.colPin}</th>
                      <th scope="col" className="hidden px-4 py-2 sm:table-cell">{a.colCity}</th>
                      <th scope="col" className="px-3 py-2 sm:px-4">{a.colStatus}</th>
                      <th scope="col" className="px-3 py-2 text-right sm:px-4">
                        <span className="sr-only">{a.colAction}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pins.rows.map((pin) => (
                      <tr key={pin.pincode} data-pincode={pin.pincode}>
                        <td className="px-3 py-2 sm:px-4">
                          <span className="font-semibold tabular-nums">{pin.pincode}</span>
                          {/* Phones: the city under the PIN, so the switch never needs a sideways scroll. */}
                          <span className="block text-xs text-ink-muted sm:hidden">{cityName(pin.city)}</span>
                        </td>
                        <td className="hidden px-4 py-2 sm:table-cell">{cityName(pin.city)}</td>
                        <td className="px-3 py-2 sm:px-4">
                          <span className={chip(pin.isActive)}>{pin.isActive ? a.active : a.inactive}</span>
                        </td>
                        <td className="px-3 py-2 text-right sm:px-4">
                          <PincodeSwitch pincode={pin.pincode} active={pin.isActive} t={a} te={t.errors} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pins.rows.length >= ADMIN_PINCODE_ROWS ? <p className="text-xs text-ink-muted">{fmt(a.pinMore, { n: ADMIN_PINCODE_ROWS })}</p> : null}
          </div>
          <PincodeImport t={a} te={t.errors} />
        </div>
      </section>
    </div>
  );
}
