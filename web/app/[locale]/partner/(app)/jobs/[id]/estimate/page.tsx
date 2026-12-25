import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getEstimateBuilder } from "@/lib/data/bookings";
import { isAppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { ServiceIcon } from "@/components/shared/service-icon";
import { EstimateBuilder } from "@/components/partner/estimate-builder";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.estimate.title };
}

async function load(actor: Actor, id: string) {
  try {
    return await getEstimateBuilder(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

/**
 * Estimate builder (P3-T09, 08-screens §1.4). Only while the job is `inspecting`; any other
 * status goes back to the job detail, which shows what to do instead.
 */
export default async function EstimateBuilderPage({ params }: PageProps<"/[locale]/partner/jobs/[id]/estimate">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // session before any DB read (cacheComponents)
  const job = await load(session.actor, id);
  if (job.status !== "inspecting") redirect(`/${locale}/partner/jobs/${id}`);
  const e = t.partner.estimate;

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/partner/jobs/${id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {e.back}
      </Link>
      <header className="flex items-center gap-3">
        <ServiceIcon icon={job.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{e.title}</h1>
          <p className="text-sm text-ink-muted">
            {locale === "hi" ? job.category.nameHi : job.category.nameEn} · <span className="tabular-nums">{job.code}</span>
          </p>
        </div>
      </header>
      {job.isWarrantyRevisit ? (
        <p className="rounded-md bg-green-50 p-3 text-sm font-medium text-green-700" data-testid="estimate-revisit">
          {t.partner.job.revisit}
        </p>
      ) : null}
      <EstimateBuilder
        bookingId={job.id}
        rateCard={job.rateCard}
        feePaise={job.inspectionFeePaise}
        plan={job.customerPlanId !== null}
        previous={job.previous}
        locale={locale}
        t={e}
        tEstimate={t.estimate}
        te={t.errors}
      />
    </div>
  );
}
