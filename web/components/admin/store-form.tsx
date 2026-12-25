"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { weekdays, type Weekday } from "@/lib/db/schema/enums";
import type { StoreFormValues } from "@/lib/stores/form";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { saveStoreAction } from "@/lib/actions/admin-stores";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Staff store form (P3-T15, 09 §6.4): name, city, address, phone, opening hours, closed days,
 * location (typed in until the Phase 4 map pin), active. The server checks everything again.
 */

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";

export function StoreForm({
  id,
  initial,
  cities,
  locale,
  t,
  days,
  te,
}: {
  /** null = add a new store. */
  id: string | null;
  initial: StoreFormValues;
  /** Service-area cities. */
  cities: string[];
  locale: string;
  t: Messages["admin"]["st"];
  days: Messages["common"]["weekdays"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [form, setForm] = useState(initial);
  const [fields, setFields] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = <K extends keyof StoreFormValues>(key: K, value: StoreFormValues[K]) => setForm((f) => ({ ...f, [key]: value }));
  const bad = (...paths: string[]) => paths.some((p) => fields.includes(p)) || undefined;
  const toggleDay = (d: Weekday) => set("closed", form.closed.includes(d) ? form.closed.filter((x) => x !== d) : [...form.closed, d]);
  // The current city stays selectable even if its area was removed.
  const cityOptions = form.city && !cities.includes(form.city) ? [form.city, ...cities] : cities;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    const payload = {
      name: form.name,
      city: form.city,
      address: form.address,
      phone: form.phone,
      openingHours: { open: form.open, close: form.close, closed: form.closed },
      lat: form.lat,
      lng: form.lng,
      isActive: form.isActive,
    };
    startTransition(async () => {
      try {
        const result = await saveStoreAction(id, payload);
        if (!result.ok) {
          setFields(result.fields ?? []);
          setProblem(result.fields?.length ? t.checkFields : result.code in te ? te[result.code as keyof typeof te] : te.generic);
          return;
        }
        setFields([]);
        router.replace(`/${locale}/admin/stores/${result.id}?saved=1`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  const fieldNotes = [
    bad("phone") && t.fieldErrors.phone,
    bad("openingHours.close", "openingHours.open") && t.fieldErrors.close,
    bad("openingHours.closed") && t.fieldErrors.closed,
    bad("lat", "lng") && t.fieldErrors.location,
  ].filter((n): n is string => Boolean(n));

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={id ? t.save : t.create}>
      <fieldset disabled={!hydrated || pending} className="grid grid-cols-1 min-w-0 gap-5 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-2 lg:items-start lg:gap-x-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2 lg:gap-x-8">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.name}</span>
            <input value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={120} placeholder={t.namePlaceholder} className={inputClass} aria-invalid={bad("name")} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.city}</span>
            <select value={form.city} onChange={(e) => set("city", e.target.value)} className={inputClass} aria-invalid={bad("city")}>
              <option value="">{t.cityPick}</option>
              {cityOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {cities.length === 0 ? <span className="block text-xs font-normal text-amber-800">{t.noCities}</span> : null}
          </label>
        </div>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.address}</span>
          <input value={form.address} onChange={(e) => set("address", e.target.value)} maxLength={300} className={inputClass} aria-invalid={bad("address")} />
          <span className="block text-xs font-normal text-ink-muted">{t.addressHint}</span>
        </label>
        <label className="block space-y-1 text-sm font-medium sm:max-w-sm">
          <span>{t.phone}</span>
          <input value={form.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" maxLength={16} className={cn(inputClass, "tabular-nums")} aria-invalid={bad("phone")} />
          <span className="block text-xs font-normal text-ink-muted">{t.phoneHint}</span>
        </label>

        <fieldset className="min-w-0 space-y-3">
          <legend className="text-sm font-semibold">{t.hoursTitle}</legend>
          <div className="flex flex-wrap gap-4">
            <label className="block space-y-1 text-sm font-medium">
              <span className="block">{t.opens}</span>
              <input type="time" value={form.open} onChange={(e) => set("open", e.target.value)} className={cn(inputClass, "w-36")} aria-invalid={bad("openingHours.open")} />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span className="block">{t.closes}</span>
              <input type="time" value={form.close} onChange={(e) => set("close", e.target.value)} className={cn(inputClass, "w-36")} aria-invalid={bad("openingHours.close")} />
            </label>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium" id="closed-days">
              {t.closedDays}
            </p>
            <div role="group" aria-labelledby="closed-days" className="flex flex-wrap gap-2">
              {weekdays.map((d) => {
                const on = form.closed.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDay(d)}
                    className={cn("min-h-11 min-w-14 rounded-full border px-3 text-sm font-semibold", on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:bg-navy-50")}
                  >
                    {days[d]}
                  </button>
                );
              })}
            </div>
          </div>
        </fieldset>

        <fieldset className="min-w-0 space-y-2">
          <legend className="text-sm font-semibold">{t.locationTitle}</legend>
          <p className="text-xs text-ink-muted">{t.locationHint}</p>
          <div className="flex flex-wrap gap-4">
            <label className="block space-y-1 text-sm font-medium">
              <span className="block">{t.lat}</span>
              <input value={form.lat} onChange={(e) => set("lat", e.target.value)} inputMode="decimal" placeholder="25.4182" className={cn(inputClass, "w-44 tabular-nums")} aria-invalid={bad("lat")} />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span className="block">{t.lng}</span>
              <input value={form.lng} onChange={(e) => set("lng", e.target.value)} inputMode="decimal" placeholder="86.1272" className={cn(inputClass, "w-44 tabular-nums")} aria-invalid={bad("lng")} />
            </label>
          </div>
        </fieldset>

        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold lg:col-span-2">
          <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} className="size-5 accent-navy-700" />
          {t.activeLabel}
        </label>
      </fieldset>

      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      {fieldNotes.map((n) => (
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
