"use client";

import { useId, useRef, useState } from "react";
import { Bold, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { LONG_LINE, checkTemplate, longLines, renderTemplate, type TokenValues } from "@/lib/cms/tokens";
import { Markdown } from "@/components/cms/markdown";
import { cn } from "@/lib/utils/cn";

/*
 * A page body in Markdown (AC-T11, 09 §7.3): a textarea with a small toolbar that wraps the
 * selection (or the selected lines) in Markdown, and Write · Preview with the site's own renderer.
 * With `values` (AC-T24, §7.8): an Insert token menu, the preview fills the tokens with today's
 * values (a missing one as [OWNER: …]), and the problems are listed under the field.
 */

type T = Messages["admin"]["pageEditor"]["markdown"];

export type MarkdownTool = "heading" | "bold" | "italic" | "list" | "numbered" | "quote" | "link";

/** The text after applying `tool` to the selection [start, end), and the new selection. */
export function applyTool(text: string, start: number, end: number, tool: MarkdownTool): { text: string; start: number; end: number } {
  const selected = text.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string) => {
    const inner = selected || placeholder;
    return { text: text.slice(0, start) + before + inner + after + text.slice(end), start: start + before.length, end: start + before.length + inner.length };
  };
  if (tool === "bold") return wrap("**", "**", "bold");
  if (tool === "italic") return wrap("*", "*", "italic");
  if (tool === "link") return wrap("[", "](https://)", "link");
  // Line tools: every line the selection touches gets the prefix.
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = text.indexOf("\n", end > start ? end - 1 : end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const prefixed = lines.map((line, i) => (tool === "heading" ? "## " : tool === "list" ? "- " : tool === "numbered" ? `${i + 1}. ` : "> ") + line).join("\n");
  return { text: text.slice(0, lineStart) + prefixed + text.slice(lineEnd), start: lineStart, end: lineStart + prefixed.length };
}

export type InsertItem = { name: string; label: string; kind: "token" | "condition" };

/** The text with `{{name}}` at the caret, or `{{#if name}}…{{/if}}` around the selection, and the new selection. */
export function insertToken(text: string, start: number, end: number, item: Pick<InsertItem, "name" | "kind">): { text: string; start: number; end: number } {
  if (item.kind === "token") {
    const tag = `{{${item.name}}}`;
    return { text: text.slice(0, start) + tag + text.slice(end), start: start + tag.length, end: start + tag.length };
  }
  const open = `{{#if ${item.name}}}`;
  const inner = text.slice(start, end);
  return { text: `${text.slice(0, start)}${open}${inner}{{/if}}${text.slice(end)}`, start: start + open.length, end: start + open.length + inner.length };
}

const TOOLS: { tool: MarkdownTool; Icon: typeof Bold }[] = [
  { tool: "heading", Icon: Heading2 },
  { tool: "bold", Icon: Bold },
  { tool: "italic", Icon: Italic },
  { tool: "list", Icon: List },
  { tool: "numbered", Icon: ListOrdered },
  { tool: "quote", Icon: Quote },
  { tool: "link", Icon: Link2 },
];

export function MarkdownField({
  label,
  value,
  onChange,
  lang,
  invalid,
  insert,
  values,
  t,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  lang: "en" | "hi";
  invalid?: boolean;
  /** The Insert token menu (tokens, then conditions). */
  insert?: InsertItem[];
  /** Today's values in this field's language: preview and problems. */
  values?: TokenValues;
  t: T;
}) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");

  function use(tool: MarkdownTool) {
    const el = area.current!;
    apply(applyTool(value, el.selectionStart, el.selectionEnd, tool));
  }

  function put(name: string) {
    const item = insert!.find((i) => i.name === name)!;
    const el = area.current!;
    apply(insertToken(value, el.selectionStart, el.selectionEnd, item));
  }

  function apply(next: { text: string; start: number; end: number }) {
    const el = area.current!;
    onChange(next.text);
    // After React writes the new value, put the selection back on what was changed.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        <div role="group" aria-label={`${label}: ${t.write} / ${t.preview}`} className="flex rounded-md border border-border text-xs font-semibold">
          {(["write", "preview"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn("px-2.5 py-1", mode === m ? "bg-navy-700 text-on-strong" : "text-ink-muted hover:text-ink")}
            >
              {t[m]}
            </button>
          ))}
        </div>
      </div>
      {mode === "write" ? (
        <>
          <div role="toolbar" aria-label={t.toolbar} aria-controls={id} className="flex flex-wrap gap-1">
            {TOOLS.map(({ tool, Icon }) => (
              <button
                key={tool}
                type="button"
                title={t.tools[tool]}
                aria-label={t.tools[tool]}
                onClick={() => use(tool)}
                className="rounded-md border border-border p-1.5 text-ink-muted hover:border-navy-700 hover:text-navy-700"
              >
                <Icon aria-hidden="true" className="size-4" />
              </button>
            ))}
            {insert?.length ? (
              <select
                aria-label={t.insertToken}
                value=""
                onChange={(e) => put(e.target.value)}
                className="w-36 max-w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs font-semibold text-navy-700 hover:border-navy-700"
              >
                <option value="">{t.insertToken}</option>
                <optgroup label={t.valuesGroup}>
                  {insert
                    .filter((i) => i.kind === "token")
                    .map((i) => (
                      <option key={i.name} value={i.name}>{`${i.label} · {{${i.name}}}`}</option>
                    ))}
                </optgroup>
                <optgroup label={t.conditionsGroup}>
                  {insert
                    .filter((i) => i.kind === "condition")
                    .map((i) => (
                      <option key={i.name} value={i.name}>
                        {i.label}
                      </option>
                    ))}
                </optgroup>
              </select>
            ) : null}
          </div>
          <textarea
            ref={area}
            id={id}
            lang={lang}
            value={value}
            rows={14}
            aria-invalid={invalid || undefined}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600"
          />
        </>
      ) : (
        <div lang={lang} className="min-h-40 rounded-[10px] border border-border bg-bg p-3" data-testid={`preview-${lang}`}>
          {value.trim() ? <Markdown source={values ? renderTemplate(value, values, "check") : value} className="text-ink" /> : <p className="text-sm text-ink-muted">{t.empty}</p>}
        </div>
      )}
      {values ? <Lint value={value} values={values} lang={lang} t={t} /> : null}
    </div>
  );
}

/** What keeps this text from being published (red), and advice (muted). Nothing when all is well. */
function Lint({ value, values, lang, t }: { value: string; values: TokenValues; lang: string; t: T }) {
  const { errors, placeholders } = checkTemplate(value, values);
  const long = longLines(value);
  if (!errors.length && !placeholders.length && !long) return null;
  return (
    <ul className="space-y-1 text-xs" data-testid={`lint-${lang}`}>
      {errors.map((e) => (
        <li key={e} className="font-semibold text-red-600">
          {e === "unclosed" ? t.lintUnclosed : e === "stray" ? t.lintStray : fmt(t.lintUnknown, { name: e.slice("unknown:".length) })}
        </li>
      ))}
      {placeholders.length ? <li className="font-semibold text-red-600">{fmt(t.lintPlaceholders, { list: [...new Set(placeholders)].join(", ") })}</li> : null}
      {long ? <li className="text-ink-muted">{fmt(t.lintLong, { n: long, max: LONG_LINE })}</li> : null}
    </ul>
  );
}
