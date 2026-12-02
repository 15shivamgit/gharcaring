import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { SERVICES, findService } from "@/lib/catalog/services";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { PriceRow } from "@/components/shared/price-row";
import { Card } from "@/components/ui/card";

export async function generateStaticParams() {
  return SERVICES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/services/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const service = findService(slug);
  if (!service) return {};
  const t = await getDictionary();
  return {
    title: t.services[service.key].name,
    description: t.services[service.key].description,
  };
}

export default async function ServicePage({ params }: PageProps<"/[locale]/services/[slug]">) {
  const { slug } = await params;
  const service = findService(slug);
  if (!service) notFound();

  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const copy = t.services[service.key];
  const others = SERVICES.filter((s) => s.slug !== service.slug);

  return (
    <div className="mx-auto max-w-[1120px] px-4 py-6 md:px-6 md:py-10">
      <Link
        href={`/${locale}#services`}
        className="inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.nav.services}
      </Link>

      <div className="mt-4 grid gap-6 md:grid-cols-[1.5fr_1fr]">
        <section>
          <div className="flex items-center gap-4">
            <span className="grid size-16 place-items-center rounded-[var(--radius-lg)] bg-navy-50">
              <ServiceIcon service={service.key} className="size-11" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{copy.name}</h1>
              <p className="text-ink-muted">{copy.short}</p>
            </div>
          </div>
          <p className="mt-5 text-lg">{copy.description}</p>
          <p className="mt-4 flex gap-2 rounded-[var(--radius-md)] bg-blue-50 p-3 text-sm text-ink">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-600" />
            {t.services.pageNote}
          </p>
        </section>

        <Card className="h-fit space-y-4">
          <PriceRow label={t.common.inspectionFee} amount={formatINR(service.feePaise, locale)} emphasis />
          <div className="rounded-[var(--radius-md)] bg-orange-50 p-4">
            <p className="font-semibold">{t.services.bookingSoonTitle}</p>
            <p className="mt-1 text-sm text-ink-muted">{t.services.bookingSoonBody}</p>
          </div>
        </Card>
      </div>

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold">{t.services.otherServices}</h2>
        <ul className="flex flex-wrap gap-2">
          {others.map((s) => (
            <li key={s.slug}>
              <Link
                href={`/${locale}/services/${s.slug}`}
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface py-1.5 pr-4 pl-2 text-sm font-medium hover:border-navy-700"
              >
                <ServiceIcon service={s.key} className="size-6" />
                {t.services[s.key].name}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
