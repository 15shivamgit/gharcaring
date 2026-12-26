"use client";

import { useId, useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { SETTINGS, SETTING_GROUPS, type SettingGroup, type SettingKey, type Settings } from "@/lib/settings/registry";
import { changedSettings, toFormValues, type FieldValue, type SettingsFormValues, type Weights } from "@/lib/settings/form";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { saveSettingsAction } from "@/lib/actions/admin-settings";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * The admin Settings form (P4-T10, 08 `/admin/settings`, 09 §7.7): one tab per registry group
 * (AC-T07), one field per key, its kind from the registry. One form: Save sends only the changed
 * keys of every tab with the values they were loaded with; the server checks everything again and
 * refuses keys someone else changed meanwhile. A refused save opens the tab of the first
 * highlighted setting; tabs with one show a dot.
 */

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const WEIGHT_KEYS = ["distance", "rating", "acceptance", "inHouse"] as const;
const KEYS = Object.keys(SETTINGS) as SettingKey[];
const groupOf = (key: string) => SETTINGS[key as SettingKey]?.group;

type Text = Messages["admin"]["set"];

export function SettingsForm({
  loaded,
  t,
  slots,
  te,
  cities,
  keys = KEYS,
  initialTab,
}: {
  loaded: Settings;
  t: Text;
  slots: Messages["slots"];
  te: Messages["errors"];
  /** Service-area cities, for the city tick boxes. */
  cities: string[];
  /** The keys this staff member may edit (09 §7.7 v2); the rest are not shown. */
  keys?: readonly SettingKey[];
  /** `?tab=` from a link (e.g. the partner page's "Thresholds" → quality); ignored if not shown. */
  initialTab?: string;
}) {
  const hydrated = useHydrated();
  const groups = SETTING_GROUPS.filter((g) => keys.some((k) => SETTINGS[k].group === g));
  const [tab, setTab] = useState<SettingGroup | undefined>(groups.find((g) => g === initialTab) ?? groups[0]);
  const tabs = useRef<Partial<Record<SettingGroup, HTMLButtonElement | null>>>({});
  /** What the server holds as far as this form knows: the loaded values, plus what it saved since. */
  const [base, setBase] = useState<Settings>(loaded);
  const [form, setForm] = useState<SettingsFormValues>(() => toFormValues(loaded));
  const [bad, setBad] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string; reload?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const set = (key: SettingKey, value: FieldValue) => setForm((f) => ({ ...f, [key]: value }));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    const changes = Object.fromEntries(Object.entries(changedSettings(base, form)).filter(([key]) => keys.includes(key as SettingKey)));
    if (Object.keys(changes).length === 0) {
      setNotice({ tone: "ok", text: t.noChanges });
      return;
    }
    sending.current = true;
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await saveSettingsAction(changes);
        if (result.ok) {
          setBase((b) => ({ ...b, ...Object.fromEntries(Object.entries(changes).map(([key, c]) => [key, c!.to])) }));
          setBad([]);
          setNotice({ tone: "ok", text: t.saved });
          return;
        }
        const refused: string[] = result.keys ?? [];
        if (result.code === "SETTINGS_CHANGED") {
          const list = refused.map((k) => t.keys[k as SettingKey]?.label ?? k).join(", ");
          setNotice({ tone: "error", text: fmt(t.changed, { list }), reload: true });
        } else if (result.code === "VALIDATION" && refused.length) {
          setBad(refused);
          setTab(groupOf(refused.find((k) => groupOf(k)) ?? "") ?? tab);
          setNotice({ tone: "error", text: t.checkFields });
        } else {
          setNotice({ tone: "error", text: result.code in te ? te[result.code as keyof typeof te] : te.generic });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5" aria-label={t.title}>
      <div role="tablist" aria-label={t.tabs} className="flex gap-1 overflow-x-auto border-b border-border">
        {groups.map((group, i) => {
          const selected = tab === group;
          const hasBad = bad.some((k) => groupOf(k) === group);
          return (
            <button
              key={group}
              ref={(el) => {
                tabs.current[group] = el;
              }}
              type="button"
              role="tab"
              id={`settings-tab-${group}`}
              aria-selected={selected}
              aria-controls={`settings-panel-${group}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(group)}
              onKeyDown={(e) => {
                const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const next = groups[(i + step + groups.length) % groups.length]!;
                setTab(next);
                tabs.current[next]?.focus();
              }}
              className={cn(
                "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold whitespace-nowrap",
                selected ? "border-navy-700 text-navy-700" : "border-transparent text-ink-muted hover:text-ink",
              )}
            >
              {t.groups[group]}
              {hasBad ? (
                <span className="size-2 rounded-full bg-red-600" data-testid="tab-error">
                  <span className="sr-only">{t.tabHasErrors}</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <fieldset disabled={!hydrated || pending} className="space-y-5">
        {groups.map((group) => (
          <div key={group} role="tabpanel" id={`settings-panel-${group}`} aria-labelledby={`settings-tab-${group}`} hidden={tab !== group}>
            <fieldset className="grid grid-cols-1 min-w-0 gap-4 rounded-(--radius-lg) border border-border bg-surface p-4 xl:grid-cols-2 xl:items-start xl:gap-x-8" data-testid={`settings-${group}`}>
              <legend className="px-1 text-base font-semibold">{t.groups[group]}</legend>
              {keys
                .filter((key) => SETTINGS[key].group === group)
                .map((key) => (
                  <Field key={key} name={key} value={form[key]} onChange={(v) => set(key, v)} invalid={bad.includes(key)} t={t} slots={slots} cities={cities} />
                ))}
            </fieldset>
          </div>
        ))}
      </fieldset>

      <div className="space-y-3">
        {notice ? (
          notice.tone === "ok" ? (
            <p role="status" className="flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
              <CheckCircle2 aria-hidden="true" className="size-4" />
              {notice.text}
            </p>
          ) : (
            <div className="space-y-2">
              <FormMessage tone="error">{notice.text}</FormMessage>
              {notice.reload ? (
                <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
                  {t.reload}
                </Button>
              ) : null}
            </div>
          )
        ) : null}
        <Button type="submit" variant="primary" disabled={!hydrated || pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.saving : t.save}
        </Button>
      </div>
    </form>
  );
}

function Field({
  name,
  value,
  onChange,
  invalid,
  t,
  slots,
  cities,
}: {
  name: SettingKey;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  invalid: boolean;
  t: Text;
  slots: Messages["slots"];
  cities: string[];
}) {
  const id = useId();
  const text = t.keys[name];
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = cn(hintId, invalid && text.error && errorId);
  const hint = <span id={hintId} className="block text-xs font-normal text-ink-muted">{text.help}</span>;
  const error =
    invalid && text.error ? (
      <span id={errorId} className="block text-xs font-semibold text-red-600">
        {text.error}
      </span>
    ) : null;
  const input = SETTINGS[name].input;

  if (input === "boolean") {
    return (
      <div className="space-y-1">
        <label className="flex items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={value as boolean} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedBy} className="size-5 accent-navy-700" />
          {text.label}
        </label>
        <div className="pl-8">
          {hint}
          {error}
        </div>
      </div>
    );
  }

  if (input === "slots") {
    const chosen = value as TimeSlot[];
    return (
      <fieldset className="space-y-2" aria-describedby={describedBy} aria-invalid={invalid || undefined}>
        <legend className="text-sm font-medium">{text.label}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {timeSlots.map((slot) => (
            <label key={slot} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={chosen.includes(slot)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, slot] : chosen.filter((s) => s !== slot))}
                className="size-5 accent-navy-700"
              />
              {slots[slot]}
            </label>
          ))}
        </div>
        {hint}
        {error}
      </fieldset>
    );
  }

  if (input === "cities") {
    const chosen = value as string[];
    // Cities ticked earlier but no longer service areas stay listed, so they can be unticked.
    const all = [...new Set([...cities, ...chosen])].sort((a, b) => a.localeCompare(b));
    return (
      <fieldset className="space-y-2" aria-describedby={describedBy} aria-invalid={invalid || undefined}>
        <legend className="text-sm font-medium">{text.label}</legend>
        {all.length === 0 ? (
          <p className="text-sm text-ink-muted">{t.noCities}</p>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {all.map((city) => (
              <label key={city} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={chosen.includes(city)}
                  onChange={(e) => onChange(e.target.checked ? [...chosen, city] : chosen.filter((c) => c !== city))}
                  className="size-5 accent-navy-700"
                />
                {city}
              </label>
            ))}
          </div>
        )}
        {hint}
        {error}
      </fieldset>
    );
  }

  if (input === "weights") {
    const w = value as Record<keyof Weights, string>;
    return (
      <fieldset className="space-y-2" aria-describedby={describedBy}>
        <legend className="text-sm font-medium">{text.label}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {WEIGHT_KEYS.map((k) => (
            <label key={k} className="block space-y-1 text-sm">
              <span>{t.weights[k]}</span>
              <input
                value={w[k]}
                onChange={(e) => onChange({ ...w, [k]: e.target.value })}
                inputMode="decimal"
                className={cn(inputClass, "tabular-nums")}
                aria-invalid={invalid || undefined}
              />
            </label>
          ))}
        </div>
        {hint}
        {error}
      </fieldset>
    );
  }

  if (input === "localizedText") {
    const v = value as { en: string; hi: string };
    // Full width on wide screens: the two messages get room, and the message sits on its own row
    // right under the switch it belongs to (e.g. Maintenance mode) instead of in the other column.
    return (
      <fieldset className="space-y-2 xl:col-span-2" aria-describedby={describedBy}>
        <legend className="text-sm font-medium">{text.label}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(["en", "hi"] as const).map((lang) => (
            <label key={lang} className="block space-y-1 text-sm">
              <span>{lang === "en" ? t.english : t.hindi}</span>
              <textarea
                value={v[lang]}
                onChange={(e) => onChange({ ...v, [lang]: e.target.value })}
                maxLength={200}
                rows={3}
                lang={lang}
                className={cn(inputClass, "h-auto py-2")}
                aria-invalid={invalid || undefined}
              />
            </label>
          ))}
        </div>
        {hint}
        {error}
      </fieldset>
    );
  }

  // int · number · money · phone · text
  return (
    <label className="block space-y-1 text-sm font-medium">
      <span>{text.label}</span>
      <input
        value={value as string}
        onChange={(e) => onChange(e.target.value)}
        inputMode={input === "int" ? "numeric" : input === "phone" ? "tel" : input === "text" ? "text" : "decimal"}
        type={input === "phone" ? "tel" : "text"}
        maxLength={input === "text" ? 250 : 20}
        className={cn(inputClass, input === "text" || input === "phone" ? "max-w-sm" : "max-w-40 tabular-nums")}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      {hint}
      {error}
    </label>
  );
}
