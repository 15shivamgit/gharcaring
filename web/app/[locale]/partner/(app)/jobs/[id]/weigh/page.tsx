import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getScrapWeigh } from "@/lib/data/bookings";
import { isAppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ScrapWeighForm } from "@/components/partner/scrap-weigh-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.scrap.weighTitle };
}

async function load(actor: Actor, id: string) {
  try {
    return await getScrapWeigh(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

/**
 * Weigh scrap (P8-T18, 06 §16, 08 `/partner/jobs/[id]/weigh`). Only for a scrap pickup while
 * `inspecting`; anything else goes back to the job, which shows what to do instead.
 */
export default async function ScrapWeighPage({ params }: PageProps<"/[locale]/partner/jobs/[id]/weigh">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // session before any DB read (cacheComponents)
  const job = await load(session.actor, id);
  if (job.status !== "inspecting" || job.serviceKind !== "scrap") redirect(`/${locale}/partner/jobs/${id}`);
  const s = t.scrap;

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/partner/jobs/${id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {s.backToJob}
      </Link>
      <header className="flex items-center gap-3">
        <ServiceIcon icon={job.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{s.weighTitle}</h1>
          <p className="text-sm text-ink-muted">
            {locale === "hi" ? job.category.nameHi : job.category.nameEn} · <span className="tabular-nums">{job.code}</span>
          </p>
        </div>
      </header>
      {job.rates.length === 0 ? (
        <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700">{s.noRates}</p>
      ) : (
        <ScrapWeighForm bookingId={job.id} rates={job.rates} previous={job.previous} locale={locale} t={s} te={t.errors} />
      )}
    </div>
  );
}
