"use client";

import { useId, useRef, useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { SETTINGS, SETTING_GROUPS, type SettingKey, type Settings } from "@/lib/settings/registry";
import { changedSettings, toFormValues, type FieldValue, type SettingsFormValues, type Weights } from "@/lib/settings/form";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { saveSettingsAction } from "@/lib/actions/admin-settings";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * The admin Settings form (P4-T10, 08 `/admin/settings`, 09 §7.7 v1): one section per registry
 * group, one field per key, its kind from the registry. Save sends only the changed keys with the
 * values they were loaded with; the server checks everything again and refuses keys someone else
 * changed meanwhile.
 */

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none aria-[invalid=true]:border-red-600";
const WEIGHT_KEYS = ["distance", "rating", "acceptance", "inHouse"] as const;
const KEYS = Object.keys(SETTINGS) as SettingKey[];

type Text = Messages["admin"]["set"];

export function SettingsForm({ loaded, t, slots, te }: { loaded: Settings; t: Text; slots: Messages["slots"]; te: Messages["errors"] }) {
  const hydrated = useHydrated();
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
    const changes = changedSettings(base, form);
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
        const keys = result.keys ?? [];
        if (result.code === "SETTINGS_CHANGED") {
          const list = keys.map((k) => t.keys[k as SettingKey]?.label ?? k).join(", ");
          setNotice({ tone: "error", text: fmt(t.changed, { list }), reload: true });
        } else if (result.code === "VALIDATION" && keys.length) {
          setBad(keys);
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
      <fieldset disabled={!hydrated || pending} className="space-y-5">
        {SETTING_GROUPS.map((group) => (
          <fieldset key={group} className="space-y-4 rounded-[var(--radius-lg)] border border-border bg-surface p-4" data-testid={`settings-${group}`}>
            <legend className="px-1 text-base font-semibold">{t.groups[group]}</legend>
            {KEYS.filter((key) => SETTINGS[key].group === group).map((key) => (
              <Field key={key} name={key} value={form[key]} onChange={(v) => set(key, v)} invalid={bad.includes(key)} t={t} slots={slots} />
            ))}
          </fieldset>
        ))}
      </fieldset>

      <div className="space-y-3">
        {notice ? (
          notice.tone === "ok" ? (
            <p role="status" className="flex items-center gap-2 rounded-[var(--radius-md)] bg-green-50 p-3 text-sm font-semibold text-green-700">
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
}: {
  name: SettingKey;
  value: FieldValue;
  onChange: (value: FieldValue) => void;
  invalid: boolean;
  t: Text;
  slots: Messages["slots"];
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
    return (
      <fieldset className="space-y-2" aria-describedby={describedBy}>
        <legend className="text-sm font-medium">{text.label}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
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
        maxLength={input === "text" ? 100 : 20}
        className={cn(inputClass, input === "text" || input === "phone" ? "max-w-sm" : "max-w-40 tabular-nums")}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      {hint}
      {error}
    </label>
  );
}
