"use client";

import { useId, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import { sameJson } from "@/lib/cms/json";
import { SITE_SETTING_KEYS, type SiteSettingKey, type SiteSettingValues } from "@/lib/cms/site-settings";
import type { MediaOption } from "@/lib/data/cms";
import { saveSiteSettingsAction } from "@/lib/actions/admin-cms";
import { errorText } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/*
 * Website → Site settings (AC-T10, 09 §7.1): tagline, contact details, social links, footer text
 * and default SEO, in both languages where they are text. Only changed groups are sent, each with
 * the time it was loaded; saving makes them live at once (`cms.publish`).
 */

type T = Messages["admin"]["siteSettings"];
type Field = { name: string; kind: "pair" | "email" | "url" | "image" | "tag"; max: number; multiline?: boolean; placeholder?: string };

const GROUPS: { key: SiteSettingKey; fields: Field[] }[] = [
  { key: "site", fields: [{ name: "tagline", kind: "pair", max: 60 }] },
  {
    key: "contact",
    fields: [
      { name: "email", kind: "email", max: 120 },
      { name: "address", kind: "pair", max: 200, multiline: true },
      { name: "hours", kind: "pair", max: 80 },
    ],
  },
  {
    key: "social",
    fields: (["facebook", "instagram", "youtube", "x"] as const).map((name) => ({ name, kind: "url" as const, max: 200 })),
  },
  { key: "footer", fields: [{ name: "text", kind: "pair", max: 240, multiline: true }] },
  {
    key: "seo",
    fields: [
      { name: "title", kind: "pair", max: 60 },
      { name: "description", kind: "pair", max: 160, multiline: true },
      { name: "ogImageId", kind: "image", max: 36 },
    ],
  },
  // AC-T22 (09 §7.13): ids only, in their exact shape; loaded on the site after cookie consent.
  {
    key: "tracking",
    fields: [
      { name: "ga4", kind: "tag", max: 14, placeholder: "G-XXXXXXXXXX" },
      { name: "metaPixel", kind: "tag", max: 20, placeholder: "123456789012345" },
      { name: "googleAds", kind: "tag", max: 15, placeholder: "AW-123456789" },
    ],
  },
];

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";
type Values = Record<SiteSettingKey, Record<string, string>>;

export function SiteSettingsForm({
  initial,
  loaded,
  media,
  canSave,
  t,
  te,
}: {
  initial: SiteSettingValues;
  loaded: Partial<Record<SiteSettingKey, string>>;
  media: MediaOption[];
  canSave: boolean;
  t: T;
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const hintId = useId();
  const [values, setValues] = useState<Values>(initial as Values);
  // A save refreshes the page with the saved values and times: start from them.
  const [shown, setShown] = useState(loaded);
  if (!sameJson(shown, loaded)) {
    setShown(loaded);
    setValues(initial as Values);
  }
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const set = (key: SiteSettingKey, name: string, value: string) => {
    setValues((v) => ({ ...v, [key]: { ...v[key], [name]: value } }));
    setMessage(null);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const changed = SITE_SETTING_KEYS.filter((key) => !sameJson(values[key], (initial as Values)[key]));
    if (changed.length === 0) {
      setMessage({ tone: "success", text: t.nothingChanged });
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const result = await saveSiteSettingsAction({
        values: Object.fromEntries(changed.map((key) => [key, values[key]])),
        loaded: Object.fromEntries(changed.map((key) => [key, loaded[key] ?? null])),
      });
      setMessage(result.ok ? { tone: "success", text: t.saved } : { tone: "error", text: errorText(result.code, te) });
    } catch {
      setMessage({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid grid-cols-1 gap-5 xl:grid-cols-2 xl:items-start" onSubmit={(event) => void submit(event)} data-testid="site-settings-form">
      {GROUPS.map((group) => (
        // Short groups (Contact, Social) pair up on wide screens; the rest take the full width so
        // their English/Hindi pairs get room, and the three tracking ids share one row.
        <fieldset key={group.key} className={cn("min-w-0 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4", group.key !== "contact" && group.key !== "social" && "xl:col-span-2")}>
          <legend className="px-1 font-semibold">{t.groups[group.key]}</legend>
          {group.key === "contact" ? <p className="text-xs text-ink-muted">{t.phoneNote}</p> : null}
          {group.key === "tracking" ? <p className="text-xs text-ink-muted">{t.trackingNote}</p> : null}
          <div className={group.key === "tracking" ? "grid grid-cols-1 gap-3 md:grid-cols-3" : "space-y-3"}>
            {group.fields.map((field) => {
              const label = t.fields[field.name as keyof T["fields"]];
              const value = (name: string) => values[group.key][name] ?? "";
              if (field.kind === "pair") {
                const Input = field.multiline ? "textarea" : "input";
                return (
                  <div key={field.name} className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {(["En", "Hi"] as const).map((lang) => (
                      <label key={lang} className="block space-y-1 text-sm">
                        <span className="font-semibold">{fmt(lang === "En" ? t.inEnglish : t.inHindi, { label })}</span>
                        <Input
                          value={value(`${field.name}${lang}`)}
                          maxLength={field.max}
                          lang={lang === "En" ? "en" : "hi"}
                          {...(field.multiline ? { rows: 2 } : {})}
                          onChange={(e) => set(group.key, `${field.name}${lang}`, e.target.value)}
                          className={fieldClass}
                        />
                      </label>
                    ))}
                  </div>
                );
              }
              if (field.kind === "image") {
                return (
                  <div key={field.name} className="space-y-1 text-sm">
                    <label className="block space-y-1">
                      <span className="font-semibold">{label}</span>
                      <select value={value(field.name)} aria-describedby={hintId} onChange={(e) => set(group.key, field.name, e.target.value)} className={fieldClass}>
                        <option value="">{t.noImage}</option>
                        {media.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p id={hintId} className="text-xs text-ink-muted">
                      {t.ogHint}
                    </p>
                  </div>
                );
              }
              return (
                <label key={field.name} className="block space-y-1 text-sm">
                  <span className="font-semibold">{label}</span>
                  <input
                    type={field.kind === "tag" ? "text" : field.kind}
                    value={value(field.name)}
                    maxLength={field.max}
                    spellCheck={field.kind === "tag" ? false : undefined}
                    placeholder={field.kind === "url" ? "https://" : field.placeholder}
                    onChange={(e) => set(group.key, field.name, e.target.value)}
                    className={fieldClass}
                  />
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {message ? (
        <FormMessage tone={message.tone} className="xl:col-span-2">
          {message.text}
        </FormMessage>
      ) : null}
      {canSave ? (
        <Button type="submit" disabled={!hydrated || pending} className="justify-self-start xl:col-span-2">
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {t.save}
        </Button>
      ) : (
        <p className="text-sm text-ink-muted xl:col-span-2">{t.readOnly}</p>
      )}
    </form>
  );
}
