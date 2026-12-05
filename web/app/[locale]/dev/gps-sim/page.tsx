import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { listPartnerJobs } from "@/lib/data/bookings";
import { isLiveStatus } from "@/lib/tracking/live";
import { Skeleton } from "@/components/ui/card";
import { GpsSimulator, type SimJob } from "@/components/dev/gps-simulator";
import begusarai1 from "@/tests/fixtures/routes/begusarai-1.json";

export const metadata: Metadata = { title: "GPS simulator", robots: { index: false } };

/**
 * Dev GPS simulator (P5-T08, 07 §9): the signed-in technician's phone, replaying a ride, so live
 * tracking can be tried on a desktop. Not available in production builds.
 */
export default async function GpsSimPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const locale = await getLocale();

  return (
    <main id="main" className="mx-auto max-w-xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">GPS simulator</h1>
      <p className="text-sm text-ink-muted">
        Plays a ride as your phone would report it: every second a position goes through the partner app&apos;s sender to the live location of
        the job you pick. Close the job screen first — it would share this computer&apos;s own location too.
      </p>
      <Suspense fallback={<Skeleton className="h-64 w-full" />}>
        <Simulator locale={locale} />
      </Suspense>
    </main>
  );
}

async function Simulator({ locale }: { locale: string }) {
  const session = await requireApprovedPartner(locale);
  const { items } = await listPartnerJobs(session.actor, "today");
  const jobs: SimJob[] = items
    .filter((j) => isLiveStatus(j.status))
    .map((j) => ({ id: j.id, status: j.status, label: `${j.code} · ${j.category.nameEn} · ${j.status === "arrived" ? "arrived" : "on the way"}` }));
  return <GpsSimulator jobs={jobs} route={begusarai1} jobsHref={`/${locale}/partner/jobs`} />;
}
