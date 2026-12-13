"use client";

import { useId, useRef, useState } from "react";
import { Bold, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { Markdown } from "@/components/cms/markdown";
import { cn } from "@/lib/utils/cn";

/*
 * A page body in Markdown (AC-T11, 09 §7.3): a textarea with a small toolbar that wraps the
 * selection (or the selected lines) in Markdown, and Write · Preview with the site's own renderer.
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
  t,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  lang: "en" | "hi";
  invalid?: boolean;
  t: T;
}) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<"write" | "preview">("write");

  function use(tool: MarkdownTool) {
    const el = area.current!;
    const next = applyTool(value, el.selectionStart, el.selectionEnd, tool);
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
              className={cn("px-2.5 py-1", mode === m ? "bg-navy-700 text-white" : "text-ink-muted hover:text-ink")}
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
          {value.trim() ? <Markdown source={value} className="text-ink" /> : <p className="text-sm text-ink-muted">{t.empty}</p>}
        </div>
      )}
    </div>
  );
}
