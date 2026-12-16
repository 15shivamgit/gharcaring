"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { AlertTriangle } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";

/*
 * One bilingual field with "English" · "हिंदी" tabs (AC-T02, 09 §5 Forms). Both inputs stay in the
 * form (the hidden tab only hides its panel), so a normal submit sends both. A tab is flagged when
 * its language is empty while the other is filled; with `maxLength` each input has a counter.
 */

type Lang = "en" | "hi";
type Field = { name: string; defaultValue?: string };

export function EnHiFields({
  label,
  en,
  hi,
  multiline = false,
  rows = 3,
  maxLength,
  labels,
}: {
  label: string;
  en: Field;
  hi: Field;
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  labels: { english: string; hindi: string; missingLanguage: string; counter: string };
}) {
  const id = useId();
  const [tab, setTab] = useState<Lang>("en");
  const [values, setValues] = useState<Record<Lang, string>>({ en: en.defaultValue ?? "", hi: hi.defaultValue ?? "" });
  const tabs = useRef<Record<Lang, HTMLButtonElement | null>>({ en: null, hi: null });
  const name: Record<Lang, string> = { en: labels.english, hi: labels.hindi };
  const missing = (lang: Lang) => !values[lang].trim() && Boolean(values[lang === "en" ? "hi" : "en"].trim());

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const next: Lang = tab === "en" ? "hi" : "en";
    setTab(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${id}-label`} className="text-sm font-semibold">
          {label}
        </span>
        <div role="tablist" aria-labelledby={`${id}-label`} className="inline-flex rounded-[10px] bg-navy-50 p-1" onKeyDown={onKeyDown}>
          {(["en", "hi"] as const).map((lang) => (
            <button
              key={lang}
              ref={(el) => {
                tabs.current[lang] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${lang}`}
              aria-selected={tab === lang}
              aria-controls={`${id}-panel-${lang}`}
              tabIndex={tab === lang ? 0 : -1}
              onClick={() => setTab(lang)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-3 py-1 text-sm font-semibold",
                tab === lang ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
              )}
            >
              {name[lang]}
              {missing(lang) ? <AlertTriangle aria-hidden="true" className="size-3.5 text-orange-700" /> : null}
            </button>
          ))}
        </div>
      </div>
      {(["en", "hi"] as const).map((lang) => {
        const field = lang === "en" ? en : hi;
        const props = {
          id: `${id}-${lang}`,
          name: field.name,
          value: values[lang],
          maxLength,
          lang,
          "aria-label": `${label} (${name[lang]})`,
          onChange: (event: { target: { value: string } }) => setValues((v) => ({ ...v, [lang]: event.target.value })),
          className: "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none",
        };
        return (
          <div key={lang} role="tabpanel" id={`${id}-panel-${lang}`} aria-labelledby={`${id}-tab-${lang}`} hidden={tab !== lang} className="space-y-1">
            {multiline ? <textarea rows={rows} {...props} /> : <input {...props} className={cn(props.className, "h-11")} />}
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-orange-700">{missing(lang) ? fmt(labels.missingLanguage, { language: name[lang] }) : null}</span>
              {maxLength ? <span className="text-ink-muted tabular-nums">{fmt(labels.counter, { count: values[lang].length, max: maxLength })}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
