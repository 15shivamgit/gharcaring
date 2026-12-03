import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";

export const WIZARD_STEPS = 3;

/** "← Book AC Repair · Step 1/3" with a progress bar (08-screens "Book step 3"). */
export function WizardHeader({ title, step, backHref, t }: { title: string; step: number; backHref: string; t: Messages }) {
  const label = fmt(t.book.step, { step, total: WIZARD_STEPS });
  return (
    <header className="space-y-3">
      <div className="flex items-center gap-2">
        <Link
          href={backHref}
          aria-label={t.book.back}
          className="-ml-2 grid size-10 shrink-0 place-items-center rounded-full text-navy-700 hover:bg-navy-50"
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{title}</h1>
        <span className="text-sm font-semibold whitespace-nowrap text-ink-muted">{label}</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={WIZARD_STEPS}
        aria-valuenow={step}
        className="h-1.5 overflow-hidden rounded-full bg-navy-50"
      >
        <div className="h-full rounded-full bg-navy-700" style={{ width: `${(step / WIZARD_STEPS) * 100}%` }} />
      </div>
    </header>
  );
}
