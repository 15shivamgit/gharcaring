"use client";

import { useId } from "react";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";

/*
 * Website → SEO & city pages (P8-T07 + AC-T14): an English and a Hindi box side by side, each with
 * a character counter that turns red past the limit (the server refuses longer text anyway).
 */

export const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

export type PairLabels = { english: string; hindi: string; counter: string };

export function PairField({
  label,
  hint,
  en,
  hi,
  onChange,
  max,
  rows,
  labels,
  placeholder,
}: {
  label: string;
  hint: string;
  en: string;
  hi: string;
  onChange: (lang: "en" | "hi", value: string) => void;
  /** With a limit each box shows "12/60". */
  max?: number;
  /** A textarea with this many rows; none = a one-line input. */
  rows?: number;
  labels: PairLabels;
  placeholder?: { en: string; hi: string };
}) {
  const id = useId();
  return (
    <fieldset className="space-y-2" aria-describedby={`${id}-hint`}>
      <legend className="text-sm font-semibold">{label}</legend>
      <p id={`${id}-hint`} className="text-xs text-ink-muted">
        {hint}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {(["en", "hi"] as const).map((lang) => {
          const value = lang === "en" ? en : hi;
          const over = max !== undefined && value.trim().length > max;
          const props = {
            id: `${id}-${lang}`,
            value,
            lang,
            placeholder: placeholder?.[lang],
            "aria-describedby": max !== undefined ? `${id}-${lang}-count` : undefined,
            "aria-invalid": over || undefined,
            onChange: (e: { target: { value: string } }) => onChange(lang, e.target.value),
            className: cn(fieldClass, "aria-invalid:border-red-600"),
          };
          return (
            <div key={lang} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <label htmlFor={`${id}-${lang}`} className="font-semibold text-ink-muted">
                  {lang === "en" ? labels.english : labels.hindi}
                </label>
                {max !== undefined ? (
                  <span id={`${id}-${lang}-count`} className={over ? "font-semibold text-red-600" : "text-ink-muted"}>
                    {fmt(labels.counter, { count: value.trim().length, max })}
                  </span>
                ) : null}
              </div>
              {rows ? <textarea rows={rows} {...props} /> : <input type="text" {...props} />}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Success or error under a form; an error may list the fields to fix. */
export function Notice({ notice, testId }: { notice: { tone: "success" | "error"; text: string; fields?: string[] } | null; testId: string }) {
  if (!notice) return null;
  return (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid={testId}>
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
