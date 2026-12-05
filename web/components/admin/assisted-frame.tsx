import Link from "next/link";
import { ArrowLeft, UserCog } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import type { OwnApplication } from "@/lib/data/mechanics";

/**
 * Around the registration steps when staff fill them in for a mechanic (P3-T14): whose
 * application this is, and room for the steps' fixed bottom button on a phone.
 */
export function AssistedFrame({ application, locale, t, children }: { application: OwnApplication; locale: string; t: Messages; children: React.ReactNode }) {
  const ob = t.admin.ob;
  return (
    <div className="mx-auto max-w-xl space-y-4 pb-28 md:max-w-2xl md:pb-0">
      <Link href={`/${locale}/admin/partners`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {ob.back}
      </Link>
      <div className="flex gap-3 rounded-[var(--radius-md)] border-2 border-navy-700 bg-navy-50 p-3 text-sm" data-testid="assisted-banner">
        <UserCog aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
        <p className="min-w-0">
          <strong className="block">{fmt(ob.onBehalf, { name: application.fullName ?? application.phone, phone: application.phone })}</strong>
          <span className="text-ink-muted">{ob.onBehalfHint}</span>
        </p>
      </div>
      {children}
    </div>
  );
}
