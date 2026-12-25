import { ShieldCheck } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { planDay, planName } from "@/lib/plans/view";
import { visitsLeft } from "@/lib/plans/purchase";

export type PlanChoice = { customerPlanId: string; nameEn: string; nameHi: string; visits: number; visitsUsed: number; endsOn: string };

type Props = {
  plan: PlanChoice;
  checked: boolean;
  onChange: (checked: boolean) => void;
  locale: Locale;
  t: { planUse: string; planLeft: string };
};

/**
 * Wizard step 3's "Use my plan — no visit fee" (P9-T09, 06 §18.3): the plan for this service at the
 * chosen home, with its visits left and last day. On by default; off = an ordinary booking.
 */
export function PlanVisitChoice({ plan, checked, onChange, locale, t }: Props) {
  return (
    <label
      className="flex cursor-pointer items-start gap-3 rounded-(--radius-lg) border border-green-700 bg-green-50 p-3 has-focus-visible:outline-2 has-focus-visible:outline-navy-700"
      data-testid="plan-choice"
    >
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-green-700" name="usePlan" />
      <span className="min-w-0 space-y-0.5">
        <span className="flex items-center gap-1.5 font-semibold text-green-700">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          {t.planUse}
        </span>
        <span className="block text-sm text-ink">
          {fmt(t.planLeft, { name: planName(plan, locale), left: visitsLeft(plan), visits: plan.visits, date: planDay(plan.endsOn, locale) })}
        </span>
      </span>
    </label>
  );
}
