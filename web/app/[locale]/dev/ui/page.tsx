import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SystemCheck } from "@/components/dev/system-check";
import { Inbox } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { formatINR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { Card, Skeleton } from "@/components/ui/card";
import { StatusChip, type BookingStatus } from "@/components/shared/status-chip";
import { EmptyState } from "@/components/shared/empty-state";
import { PriceRow } from "@/components/shared/price-row";
import { ServiceIcon } from "@/components/shared/service-icon";
import { SERVICE_ICON_KEYS } from "@/lib/catalog/icons";

export const metadata: Metadata = { robots: { index: false } };

const STATUSES: BookingStatus[] = [
  "pending",
  "assigned",
  "on_the_way",
  "arrived",
  "inspecting",
  "estimate_sent",
  "in_repair",
  "completed",
  "cancelled",
];

/** Design-system preview (P0-T03). Not available in production builds. */
export default async function DevUiPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);

  return (
    <main id="main" className="mx-auto max-w-4xl space-y-8 p-6">
      <h1 className="text-2xl font-bold">GharCare UI kit</h1>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">System check</h2>
        <Suspense fallback={<Skeleton className="h-5 w-72" />}>
          <SystemCheck />
        </Suspense>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Buttons</h2>
        <div className="flex flex-wrap gap-3">
          <Button variant="cta">CTA — Book now</Button>
          <Button variant="primary">Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="success">Approve</Button>
          <Button variant="danger">Cancel booking</Button>
          <Button variant="light">Light</Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="cta" size="sm">
            Small
          </Button>
          <Button variant="cta" size="lg">
            Large
          </Button>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Status chips</h2>
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <StatusChip key={s} status={s} label={t.status[s]} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Service icons</h2>
        <div className="flex flex-wrap gap-4">
          {[...SERVICE_ICON_KEYS, "unknown"].map((key) => (
            <div key={key} className="flex flex-col items-center gap-1 text-xs">
              <ServiceIcon icon={key} />
              {key}
            </div>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="font-semibold">Price summary</h2>
          <PriceRow label={t.common.inspectionFee} amount={formatINR(19900, locale)} />
          <PriceRow label="Gas refill" amount={formatINR(150000, locale)} />
          <PriceRow label="Total" amount={formatINR(169900, locale)} emphasis />
        </Card>
        <Card className="space-y-3">
          <h2 className="font-semibold">Skeleton</h2>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-24 w-full" />
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Empty state</h2>
        <EmptyState icon={Inbox} title={t.app.bookingsTitle} body={t.app.bookingsEmpty} action={<Button variant="cta">{t.common.bookService}</Button>} />
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Typography</h2>
        <p className="text-3xl font-bold">Display 30 — रिपेयर अब आसान</p>
        <p className="text-2xl font-bold">H1 24 — मेरी बुकिंग</p>
        <p className="text-xl font-semibold">H2 20 — Section title</p>
        <p>Body 16 — टेक्नीशियन रास्ते में हैं — लगभग 12 मिनट</p>
        <p className="text-sm text-ink-muted">Small 14 muted — secondary information</p>
        <p className="text-4xl font-bold tabular-nums tracking-[0.3em]">4821</p>
      </section>
    </main>
  );
}
