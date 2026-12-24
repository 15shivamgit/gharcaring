import Link from "next/link";
import { CalendarCheck, ChevronRight } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";

/** Home → Care plans (P9-T08), shown while a plan is on sale. */
export function PlansHomeCard({ href, fromPaise, locale, t }: { href: string; fromPaise: number; locale: Locale; t: Messages["plans"] }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 hover:border-navy-700" data-testid="plans-home-card">
      <span className="grid size-10 shrink-0 place-items-center rounded-md bg-navy-50 text-navy-700">
        <CalendarCheck aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t.homeCardTitle}</span>
        <span className="block text-sm text-ink-muted">{fmt(t.homeCardBody, { amount: formatINR(fromPaise, locale) })}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
    </Link>
  );
}
