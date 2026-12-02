import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { SERVICES } from "@/lib/catalog/services";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";

export function ServiceGrid({ t, locale }: { t: Messages; locale: Locale }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {SERVICES.map((s) => (
        <li key={s.slug}>
          <Link
            href={`/${locale}/services/${s.slug}`}
            className="group flex h-full flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-border bg-surface p-4 text-center transition-colors hover:border-navy-700 hover:bg-navy-50"
          >
            <ServiceIcon service={s.key} />
            <span className="font-semibold leading-snug">{t.services[s.key].name}</span>
            <span className="text-sm font-semibold text-orange-700">
              {fmt(t.common.from, { price: formatINR(s.feePaise, locale) })}
            </span>
            <span className="text-xs text-ink-muted">{t.services[s.key].short}</span>
            <ChevronRight
              aria-hidden="true"
              className="mt-auto size-4 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-navy-700"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
