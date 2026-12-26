"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formMarginPaise, type PlanFormValues } from "@/lib/plans/form";
import { PLAN_NAME_MAX, PLAN_SUMMARY_MAX } from "@/lib/plans/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { savePlanAction } from "@/lib/actions/admin-plans";
import { formatINR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Admin → Plans form (P9-T07, 06 §18.1): names and texts in both languages, the service, visits,
 * months, price, technician pay per visit (with the margin shown as it is typed), order, on/off.
 * The server checks everything again.
 */

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";

type Service = { id: string; name: string };

export function PlanForm({
  id,
  initial,
  services,
  locale,
  t,
  te,
}: {
  /** null = a new plan. */
  id: string | null;
  initial: PlanFormValues;
  services: Service[];
  locale: Locale;
  t: Messages["admin"]["pln"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [form, setForm] = useState(initial);
  const [fields, setFields] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = <K extends keyof PlanFormValues>(key: K, value: PlanFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));
  const bad = (key: string) => fields.includes(key) || undefined;
  const margin = formMarginPaise(form);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await savePlanAction(id, form);
        if (!result.ok) {
          setFields(result.fields ?? []);
          const known = result.code !== "VALIDATION" && result.code in te ? te[result.code as keyof typeof te] : null;
          setProblem(known ?? (result.fields?.length ? t.checkFields : te.generic));
          return;
        }
        setFields([]);
        router.replace(`/${locale}/admin/plans/${result.id}?saved=1`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  const notes = (Object.keys(t.fieldErrors) as (keyof typeof t.fieldErrors)[]).filter((k) => fields.includes(k)).map((k) => t.fieldErrors[k]);
  const text = (key: "nameEn" | "nameHi", label: string) => (
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      <input value={form[key]} onChange={(e) => set(key, e.target.value)} maxLength={PLAN_NAME_MAX} className={inputClass} aria-invalid={bad(key)} />
    </label>
  );
  const area = (key: "summaryEn" | "summaryHi", label: string) => (
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      <textarea
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        maxLength={PLAN_SUMMARY_MAX}
        rows={3}
        className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600"
        aria-invalid={bad(key)}
      />
    </label>
  );
  const number = (key: "visits" | "months" | "priceRupees" | "payRupees" | "sortOrder", label: string, hint: string, max: number) => (
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      <input value={form[key]} onChange={(e) => set(key, e.target.value)} inputMode="numeric" maxLength={max} className={cn(inputClass, "tabular-nums")} aria-invalid={bad(key)} />
      <span className="block text-xs font-normal text-ink-muted">{hint}</span>
    </label>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={id ? t.save : t.create} data-testid="plan-form">
      <fieldset disabled={!hydrated || pending} className="space-y-5 rounded-(--radius-lg) border border-border bg-surface p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text("nameEn", t.nameEn)}
          {text("nameHi", t.nameHi)}
          {area("summaryEn", t.summaryEn)}
          {area("summaryHi", t.summaryHi)}
        </div>
        <p className="-mt-3 text-xs text-ink-muted">{t.summaryHint}</p>

        {/* Service leads the numbers row, so it doesn't sit alone on a half-empty row. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.service}</span>
            <select value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)} className={inputClass} aria-invalid={bad("categoryId")}>
              <option value="">{t.servicePick}</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          {number("visits", t.visits, t.visitsHint, 2)}
          {number("months", t.months, t.monthsHint, 2)}
          {number("priceRupees", t.price, t.priceHint, 6)}
          {number("payRupees", t.pay, t.payHint, 5)}
        </div>

        <div className="rounded-md bg-navy-50 p-3 text-sm" data-testid="plan-margin" aria-live="polite">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-semibold">{t.marginLabel}</span>
            <span className={cn("font-semibold tabular-nums", margin !== null && margin < 0 && "text-red-600")}>{margin === null ? "—" : margin < 0 ? `−${formatINR(-margin, locale)}` : formatINR(margin, locale)}</span>
          </p>
          <p className="mt-1 text-xs text-ink-muted">{margin !== null && margin < 0 ? t.marginNegative : t.marginHint}</p>
        </div>

        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {number("sortOrder", t.sortOrder, t.sortHint, 3)}

          <label className="flex min-h-11 items-start gap-3 text-sm xl:col-span-3">
            <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} className="mt-0.5 size-5 accent-navy-700" />
            <span>
              <span className="block font-semibold">{t.activeLabel}</span>
              <span className="block text-xs text-ink-muted">{t.activeHint}</span>
            </span>
          </label>
        </div>
      </fieldset>

      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      {notes.map((n) => (
        <FormMessage key={n} tone="error">
          {n}
        </FormMessage>
      ))}
      <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.saving : id ? t.save : t.create}
      </Button>
    </form>
  );
}
