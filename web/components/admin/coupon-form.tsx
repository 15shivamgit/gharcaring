"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { CouponFormValues } from "@/lib/coupons/form";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { saveCouponAction } from "@/lib/actions/admin-coupons";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Admin → Coupons form (P9-T01, 06 §17.1): code, flat ₹ or % (with an optional cap), services,
 * valid days, total uses, first booking only, note, active. The server checks everything again.
 */

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";

type Service = { id: string; name: string };

export function CouponForm({
  id,
  initial,
  services,
  codeLocked = false,
  locale,
  t,
  te,
}: {
  /** null = a new coupon. */
  id: string | null;
  initial: CouponFormValues;
  services: Service[];
  /** A booking used it: the code can't change (COUPON_CODE_LOCKED). */
  codeLocked?: boolean;
  locale: string;
  t: Messages["admin"]["cpn"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [form, setForm] = useState(initial);
  const [fields, setFields] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = <K extends keyof CouponFormValues>(key: K, value: CouponFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));
  const bad = (key: string) => fields.includes(key) || undefined;
  const toggleService = (sid: string) =>
    set("categoryIds", form.categoryIds.includes(sid) ? form.categoryIds.filter((x) => x !== sid) : [...form.categoryIds, sid]);
  const flat = form.kind === "flat";
  const maxHintId = useId();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await saveCouponAction(id, form);
        if (!result.ok) {
          setFields(result.fields ?? []);
          const known = result.code !== "VALIDATION" && result.code in te ? te[result.code as keyof typeof te] : null;
          setProblem(known ?? (result.fields?.length ? t.checkFields : te.generic));
          return;
        }
        setFields([]);
        router.replace(`/${locale}/admin/coupons/${result.id}?saved=1`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  const notes = (Object.keys(t.fieldErrors) as (keyof typeof t.fieldErrors)[]).filter((k) => fields.includes(k)).map((k) => t.fieldErrors[k]);

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={id ? t.save : t.create} data-testid="coupon-form">
      <fieldset disabled={!hydrated || pending} className="space-y-5 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-5 lg:space-y-0">
        <label className="block space-y-1 text-sm font-medium sm:max-w-sm">
          <span>{t.code}</span>
          <input
            value={form.code}
            onChange={(e) => set("code", e.target.value.toUpperCase())}
            maxLength={20}
            autoCapitalize="characters"
            spellCheck={false}
            readOnly={codeLocked}
            placeholder="DIWALI100"
            className={cn(inputClass, "font-mono tracking-wide uppercase read-only:bg-navy-50")}
            aria-invalid={bad("code")}
          />
          <span className="block text-xs font-normal text-ink-muted">{codeLocked ? t.codeLocked : t.codeHint}</span>
        </label>

        {/* The kind beside its amount (inputs aligned at the bottom), so this column is about as short as Code's. */}
        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold">{t.kindLabel}</legend>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex flex-wrap gap-x-4">
              {(["flat", "percent"] as const).map((k) => (
                <label key={k} className="flex min-h-11 items-center gap-2 text-sm font-medium">
                  <input type="radio" name="coupon-kind" checked={form.kind === k} onChange={() => set("kind", k)} className="size-5 accent-navy-700" />
                  {k === "flat" ? t.flat : t.percent}
                </label>
              ))}
            </div>
            {flat ? (
              <label className="block w-full min-w-0 space-y-1 text-sm font-medium sm:w-44">
                <span>{t.amount}</span>
                <input value={form.amountRupees} onChange={(e) => set("amountRupees", e.target.value)} inputMode="numeric" maxLength={7} className={cn(inputClass, "tabular-nums")} aria-invalid={bad("amountRupees")} />
              </label>
            ) : (
              <div className="grid w-full min-w-0 grid-cols-1 gap-4 sm:w-auto sm:min-w-56 sm:flex-1 sm:grid-cols-2">
                {/* Labels sit on the input (justify-end), so the two inputs line up when one label wraps. */}
                <label className="flex min-w-0 flex-col justify-end gap-1 text-sm font-medium">
                  <span>{t.percentLabel}</span>
                  <input value={form.percent} onChange={(e) => set("percent", e.target.value)} inputMode="numeric" maxLength={3} className={cn(inputClass, "tabular-nums")} aria-invalid={bad("percent")} />
                </label>
                <label className="flex min-w-0 flex-col justify-end gap-1 text-sm font-medium">
                  <span>{t.maxLabel}</span>
                  <input
                    value={form.maxRupees}
                    onChange={(e) => set("maxRupees", e.target.value)}
                    inputMode="numeric"
                    maxLength={7}
                    className={cn(inputClass, "tabular-nums")}
                    aria-invalid={bad("maxRupees")}
                    aria-describedby={maxHintId}
                  />
                </label>
              </div>
            )}
          </div>
          {flat ? null : (
            <p id={maxHintId} className="text-xs text-ink-muted">
              {t.maxHint}
            </p>
          )}
          <p className="text-xs text-ink-muted">{t.kindHint}</p>
        </fieldset>

        <fieldset className="space-y-2 lg:col-span-2">
          <legend className="text-sm font-semibold">{t.services}</legend>
          <p className="text-xs text-ink-muted">{t.servicesHint}</p>
          <div className="grid grid-cols-2 gap-x-4 lg:grid-cols-3 xl:grid-cols-4">
            {services.map((s) => (
              <label key={s.id} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={form.categoryIds.includes(s.id)} onChange={() => toggleService(s.id)} className="size-5 accent-navy-700" />
                {s.name}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-2">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.validFrom}</span>
            <input type="date" value={form.validFrom} onChange={(e) => set("validFrom", e.target.value)} className={inputClass} aria-invalid={bad("validFrom")} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.validUntil}</span>
            <input type="date" value={form.validUntil} onChange={(e) => set("validUntil", e.target.value)} className={inputClass} aria-invalid={bad("validUntil")} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.maxUses}</span>
            <input value={form.maxUses} onChange={(e) => set("maxUses", e.target.value)} inputMode="numeric" maxLength={7} className={cn(inputClass, "tabular-nums")} aria-invalid={bad("maxUses")} />
          </label>
        </div>
        <p className="-mt-3 text-xs text-ink-muted lg:col-span-2">{t.limitsHint}</p>

        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input type="checkbox" checked={form.firstBookingOnly} onChange={(e) => set("firstBookingOnly", e.target.checked)} className="mt-0.5 size-5 accent-navy-700" />
          <span>
            <span className="block font-semibold">{t.firstOnly}</span>
            <span className="block text-xs text-ink-muted">{t.firstOnlyHint}</span>
          </span>
        </label>

        <label className="block space-y-1 text-sm font-medium">
          <span>{t.note}</span>
          <input value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={200} className={inputClass} aria-invalid={bad("note")} />
        </label>

        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={form.active} onChange={(e) => set("active", e.target.checked)} className="size-5 accent-navy-700" />
          {t.activeLabel}
        </label>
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
