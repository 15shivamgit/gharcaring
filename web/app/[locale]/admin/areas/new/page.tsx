import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { areaCitiesFor } from "@/lib/data/areas";
import { AreaForm } from "@/components/admin/area-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ar.newTitle} · ${t.admin.title}` };
}

/** Add a service area (P4-T05, 09 §6.4). */
export default async function AdminAreaNewPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("areas.edit", locale);
  const a = t.admin.ar;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/areas`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {a.back}
      </Link>
      <h1 className="text-2xl font-bold">{a.newTitle}</h1>
      <AreaForm
        id={null}
        initial={{ city: "", centerLat: "", centerLng: "", radiusKm: "10", isActive: false }}
        cities={areaCitiesFor(session.actor)}
        locale={locale}
        t={a}
        te={t.errors}
      />
    </div>
  );
}
