import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope } from "@/lib/auth/permissions";
import { listActiveAreas } from "@/lib/data/areas";
import { listActiveCategories } from "@/lib/data/catalog";
import { BroadcastForm } from "@/components/admin/broadcast-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.comms.newBroadcast} · ${t.admin.title}` };
}

/** New broadcast (AC-T08, 09 §6.6): the staff member's cities, the active services as skills. */
export default async function NewBroadcastPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("comms.broadcast", locale);
  const scope = cityScope(actor);
  const [areas, categories] = await Promise.all([scope ? Promise.resolve([]) : listActiveAreas(), listActiveCategories()]);
  const cities = scope ?? [...new Set(areas.map((a) => a.city))].sort();
  const c = t.admin.comms;
  const back = `/${locale}/admin/communication/broadcasts`;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href={back} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.tabs.broadcasts}
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{c.newBroadcast}</h1>
        <p className="text-sm text-ink-muted">{c.formIntro}</p>
      </div>
      <BroadcastForm
        base={back}
        cities={cities}
        scoped={scope !== null}
        skills={categories.map((cat) => ({ id: cat.id, name: locale === "hi" ? cat.nameHi : cat.nameEn }))}
        t={c}
        te={t.errors}
      />
    </div>
  );
}
