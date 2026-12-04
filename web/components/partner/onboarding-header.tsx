import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { ONBOARDING_STEPS, stepNumber, type WizardScreen } from "@/lib/mechanics/application";
import { cn } from "@/lib/utils/cn";

/**
 * "Join GharCare Partner · Step 2 of 4" with the four named steps (08-screens §1.4):
 * done steps are ticked, the current one is highlighted. On the final review screen all four
 * are done.
 */
export function OnboardingHeader({ step, backHref, t }: { step: WizardScreen; backHref?: string; t: Messages["partner"]["onb"] }) {
  const total = ONBOARDING_STEPS.length;
  const current = step === "review" ? total + 1 : stepNumber(step);
  const label = step === "review" ? t.reviewEyebrow : fmt(t.stepOf, { step: current, total });
  return (
    <header className="space-y-4">
      <div className="flex items-center gap-2">
        {backHref ? (
          <Link href={backHref} aria-label={t.back} className="-ml-2 grid size-11 shrink-0 place-items-center rounded-full text-navy-700 hover:bg-navy-50">
            <ArrowLeft aria-hidden="true" className="size-6" />
          </Link>
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink-muted">{label}</p>
          <h1 className="text-2xl font-bold">{step === "review" ? t.reviewTitle : t.steps[step]}</h1>
        </div>
      </div>
      <ol className="grid grid-cols-4 gap-2" aria-label={t.title}>
        {ONBOARDING_STEPS.map((s, i) => {
          const n = i + 1;
          const done = n < current;
          const now = n === current;
          return (
            <li key={s.key} aria-current={now ? "step" : undefined} className="space-y-1">
              <div className={cn("h-2 rounded-full", done || now ? "bg-navy-700" : "bg-navy-50")} />
              <p className={cn("flex items-center gap-1 text-xs leading-tight", now ? "font-bold text-navy-700" : "text-ink-muted")}>
                {done ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-green-700" /> : null}
                {t.steps[s.key]}
              </p>
            </li>
          );
        })}
      </ol>
    </header>
  );
}
