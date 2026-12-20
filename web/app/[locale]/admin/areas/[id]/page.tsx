import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { areaCitiesFor, getAreaForAdmin } from "@/lib/data/areas";
import { CITIES } from "@/lib/catalog/cities";
import { isAppError } from "@/lib/errors";
import { AreaForm } from "@/components/admin/area-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ar.title} · ${t.admin.title}` };
}

/** Edit one service area (P4-T05, 09 §6.4). */
export default async function AdminAreaEditPage({ params, searchParams }: PageProps<"/[locale]/admin/areas/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  let area;
  try {
    area = await getAreaForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const a = t.admin.ar;
  const city = CITIES.find((c) => c.en === area.city)?.[locale] ?? area.city;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/areas`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {a.back}
      </Link>
      <h1 className="text-2xl font-bold">{fmt(a.editTitle, { city })}</h1>
      {query.saved === "1" ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {a.saved}
        </p>
      ) : null}
      <AreaForm
        id={area.id}
        initial={{ city: area.city, centerLat: String(area.centerLat), centerLng: String(area.centerLng), radiusKm: String(area.radiusKm), isActive: area.isActive }}
        cities={areaCitiesFor(session.actor)}
        locale={locale}
        t={a}
        te={t.errors}
      />
    </div>
  );
}
