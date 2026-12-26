"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Check, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { SERVICE_RADIUS_KM } from "@/lib/validation/mechanic-limits";
import { saveSkillsStepAction } from "@/lib/actions/partner-onboarding";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { ServiceIcon } from "@/components/shared/service-icon";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Missing = keyof Messages["partner"]["onb"]["missing"];

/** Registration step 2 (P3-T02, FR-M-01): skills as service tiles, base city, travel radius. */
export function SkillsStep({
  target,
  services,
  cities,
  initial,
  t,
  te,
}: {
  target: WizardTarget;
  services: { id: string; icon: string; name: string }[];
  cities: string[];
  initial: { categoryIds: string[]; baseCity: string | null; serviceRadiusKm: number };
  t: Messages["partner"]["onb"];
  te: Messages["errors"];
}) {
  const id = useId();
  const router = useRouter();
  const hydrated = useHydrated();
  const [picked, setPicked] = useState<string[]>(initial.categoryIds);
  const [city, setCity] = useState(initial.baseCity ?? (cities.length === 1 ? cities[0]! : ""));
  const [radius, setRadius] = useState(initial.serviceRadiusKm);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const missing: Missing[] = [];
  if (picked.length === 0) missing.push("skills");
  if (!city) missing.push("baseCity");
  const bad = (m: Missing) => tried && missing.includes(m);

  function save() {
    setTried(true);
    setProblem(null);
    if (missing.length) return;
    startSave(async () => {
      try {
        const result = await saveSkillsStepAction({ categoryIds: picked, baseCity: city, serviceRadiusKm: radius, mechanicId: target.mechanicId });
        if (!result.ok) return setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
        router.push(`${target.base}/documents`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    // Disabled until hydrated: a tap or a picked photo before React is ready would be lost.
    // Wide screens: the skill tiles across the top, city and travel distance side by side under them, Continue under the distance.
    <fieldset disabled={!hydrated} className="min-w-0">
      {/* A grid inside the fieldset (not on it): older browsers ignore grid on <fieldset>. */}
      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <fieldset className="space-y-3 lg:col-span-2">
          <legend className="text-lg font-semibold">{t.skillsTitle}</legend>
          <p className="text-sm text-ink-muted">{t.skillsHelp}</p>
          <div className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6", bad("skills") && "rounded-md outline-2 outline-offset-4 outline-red-600")}>
            {services.map((s) => {
              const on = picked.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.id) : [...p, s.id]))}
                  className={cn(
                    "relative flex min-h-28 flex-col items-center justify-center gap-2 rounded-(--radius-lg) border-2 p-3 text-center text-base font-semibold",
                    on ? "border-navy-700 bg-navy-50" : "border-border bg-surface hover:border-navy-700",
                  )}
                >
                  {on ? (
                    <span aria-hidden="true" className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-navy-700 text-on-strong">
                      <Check className="size-4" />
                    </span>
                  ) : null}
                  <ServiceIcon icon={s.icon} className="size-11" />
                  {s.name}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block space-y-2">
          <span className="text-lg font-semibold">{t.city}</span>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-invalid={bad("baseCity") || undefined}
            className={cn("h-14 w-full rounded-md border-2 bg-surface px-4 text-lg text-ink focus:border-navy-700", bad("baseCity") ? "border-red-600" : "border-border")}
          >
            <option value="">{t.pickCity}</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="block text-sm text-ink-muted">{t.cityHelp}</span>
        </label>

        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`${id}-radius`} className="text-lg font-semibold">
              {t.radius}
            </label>
            <output htmlFor={`${id}-radius`} className="text-xl font-bold text-navy-700 tabular-nums" data-testid="radius-value">
              {fmt(t.radiusValue, { km: radius })}
            </output>
          </div>
          <input
            id={`${id}-radius`}
            type="range"
            min={SERVICE_RADIUS_KM.min}
            max={SERVICE_RADIUS_KM.max}
            step={1}
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
            aria-valuetext={fmt(t.radiusValue, { km: radius })}
            className="h-10 w-full accent-navy-700"
          />
          <div className="flex justify-between text-sm text-ink-muted tabular-nums">
            <span>{fmt(t.radiusValue, { km: SERVICE_RADIUS_KM.min })}</span>
            <span>{fmt(t.radiusValue, { km: SERVICE_RADIUS_KM.max })}</span>
          </div>
        </div>

        <div data-own-bottom-bar className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface p-4 md:static md:border-0 md:bg-transparent md:p-0 lg:col-start-2">
          <div className="mx-auto max-w-xl space-y-2 md:mx-0 md:max-w-md lg:max-w-none">
            {tried && missing.length ? (
              <FormMessage tone="error">
                {t.missingTitle} {missing.map((m) => t.missing[m]).join(", ")}
              </FormMessage>
            ) : null}
            {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
            <Button variant="cta" block className="h-14 text-lg" onClick={save} disabled={saving} aria-busy={saving}>
              {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {saving ? t.saving : t.continue}
            </Button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}
