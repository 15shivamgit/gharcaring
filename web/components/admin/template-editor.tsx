"use client";

import { useId, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import type { NotificationType } from "@/lib/notifications/catalog";
import { previewText, unknownVariables, type Draft } from "@/lib/comms/templates";
import { saveTemplateAction, testTemplateAction } from "@/lib/actions/admin-comms";
import type { TemplateTestResult } from "@/lib/services/message-templates";
import { errorText } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

type Field = keyof Draft;
const FIELDS: { key: Field; lang: Locale; part: "title" | "body"; max: number }[] = [
  { key: "titleEn", lang: "en", part: "title", max: 80 },
  { key: "bodyEn", lang: "en", part: "body", max: 240 },
  { key: "titleHi", lang: "hi", part: "title", max: 80 },
  { key: "bodyHi", lang: "hi", part: "body", max: 240 },
];
const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

const sameDraft = (a: Draft, b: Draft) => FIELDS.every((f) => a[f.key] === b[f.key]);

export type PreviewMessages = Record<Locale, { notifications: Messages["notifications"]; slots: Messages["slots"] }>;

/**
 * The template editor (AC-T08, 09 §6.6): both languages' title and message, variable chips that go
 * in at the cursor of the last field used, a live preview with sample values, "Send test to me"
 * and Save (a new active version). The server checks the variables and lengths again.
 */
export function TemplateEditor({
  type,
  initial,
  allowed,
  previewMessages,
  t,
  te,
}: {
  type: NotificationType;
  initial: Draft;
  allowed: string[];
  previewMessages: PreviewMessages;
  t: Messages["admin"]["comms"];
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const id = useId();
  const [draft, setDraft] = useState<Draft>(initial);
  // A restore or "Back to default" changes the text in use: start from it (a save leaves it as typed).
  const [shown, setShown] = useState(initial);
  if (!sameDraft(shown, initial)) {
    setShown(initial);
    setDraft(initial);
  }
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const refs = useRef<Partial<Record<Field, HTMLInputElement | HTMLTextAreaElement | null>>>({});
  const last = useRef<Field>("titleEn");

  const unknown = unknownVariables(draft, allowed);
  const empty = FIELDS.some((f) => !draft[f.key].trim());
  const label = (f: (typeof FIELDS)[number]) => `${f.part === "title" ? t.titleLabel : t.bodyLabel} (${f.lang === "en" ? t.english : t.hindi})`;

  function change(key: Field, value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
  }

  function insert(variable: string) {
    const key = last.current;
    const el = refs.current[key]!; // every field is rendered
    const text = `{${variable}}`;
    const value = draft[key];
    const start = Number(el.selectionStart);
    change(key, value.slice(0, start) + text + value.slice(Number(el.selectionEnd)));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + text.length, start + text.length);
    });
  }

  // The buttons are disabled while one runs.
  async function act(which: "save" | "test") {
    if (empty) return setMessage({ tone: "error", text: t.fillAll });
    setBusy(which);
    setMessage(null);
    try {
      let tested: TemplateTestResult | null = null;
      let failure: { code: string; detail?: string } | null = null;
      if (which === "save") {
        const result = await saveTemplateAction(type, { ...draft, note });
        if (!result.ok) failure = result;
      } else {
        const result = await testTemplateAction(type, draft);
        if (result.ok) tested = result.result;
        else failure = result;
      }
      if (failure) {
        setMessage({ tone: "error", text: failure.detail ? fmt(t.unknownVars, { vars: failure.detail }) : errorText(failure.code, te) });
      } else if (tested) {
        setMessage({ tone: tested === "sent" ? "success" : "error", text: t.test[tested] });
      } else {
        setNote("");
        setMessage({ tone: "success", text: t.saved });
      }
    } catch {
      setMessage({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setBusy(null);
    }
  }

  const spinner = <Loader2 aria-hidden="true" className="animate-spin" />;

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]" data-testid="template-editor">
      <div className="space-y-4">
        <div className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
          <p className="text-sm font-semibold">{t.variables}</p>
          {allowed.length ? (
            <>
              <p className="text-xs text-ink-muted">{t.variablesHint}</p>
              <div className="flex flex-wrap gap-2">
                {allowed.map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!hydrated}
                    onMouseDown={(e) => e.preventDefault()} // keep the cursor in the field
                    onClick={() => insert(v)}
                    className="rounded-full bg-navy-50 px-3 py-1 font-mono text-xs font-semibold text-navy-700 hover:bg-navy-100"
                  >
                    {`{${v}}`}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs text-ink-muted">{t.noVariables}</p>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {(["en", "hi"] as const).map((lang) => (
            <fieldset key={lang} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" lang={lang}>
              <legend className="px-1 text-sm font-semibold">{lang === "en" ? t.english : t.hindi}</legend>
              {FIELDS.filter((f) => f.lang === lang).map((f) => {
                const props = {
                  id: `${id}-${f.key}`,
                  value: draft[f.key],
                  maxLength: f.max,
                  "aria-label": label(f),
                  onFocus: () => {
                    last.current = f.key;
                  },
                  onChange: (e: { target: { value: string } }) => change(f.key, e.target.value),
                  className: fieldClass,
                };
                return (
                  <div key={f.key} className="space-y-1">
                    <label htmlFor={props.id} className="text-sm font-medium text-ink-muted">
                      {f.part === "title" ? t.titleLabel : t.bodyLabel}
                    </label>
                    {f.part === "title" ? (
                      <input
                        {...props}
                        ref={(el) => {
                          refs.current[f.key] = el;
                        }}
                        data-field={f.key}
                      />
                    ) : (
                      <textarea
                        {...props}
                        rows={4}
                        ref={(el) => {
                          refs.current[f.key] = el;
                        }}
                        data-field={f.key}
                      />
                    )}
                    <p className="text-right text-xs text-ink-muted tabular-nums">{fmt(t.counter, { count: draft[f.key].length, max: f.max })}</p>
                  </div>
                );
              })}
            </fieldset>
          ))}
        </div>

        {unknown.length ? <FormMessage tone="error">{fmt(t.unknownVars, { vars: unknown.map((v) => `{${v}}`).join(", ") })}</FormMessage> : null}

        <div className="space-y-1">
          <label htmlFor={`${id}-note`} className="text-sm font-medium text-ink-muted">
            {t.note}
          </label>
          <input id={`${id}-note`} value={note} maxLength={200} placeholder={t.notePlaceholder} onChange={(e) => setNote(e.target.value)} className={fieldClass} />
        </div>

        {message ? <FormMessage tone={message.tone}>{message.text}</FormMessage> : null}

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => act("save")} disabled={!hydrated || busy !== null || unknown.length > 0}>
            {busy === "save" ? spinner : null}
            {busy === "save" ? t.saving : t.save}
          </Button>
          <Button variant="outline" onClick={() => act("test")} disabled={!hydrated || busy !== null || unknown.length > 0}>
            {busy === "test" ? spinner : <Send aria-hidden="true" />}
            {busy === "test" ? t.testing : t.sendTest}
          </Button>
        </div>
      </div>

      <aside aria-labelledby={`${id}-preview`} className="space-y-3">
        <div>
          <h2 id={`${id}-preview`} className="font-semibold">
            {t.preview}
          </h2>
          <p className="text-xs text-ink-muted">{t.previewHint}</p>
        </div>
        {(["en", "hi"] as const).map((lang) => {
          const text = previewText(type, draft, lang, previewMessages[lang]);
          return (
            <div key={lang} lang={lang} className="space-y-1 rounded-(--radius-lg) bg-navy-900 p-3 text-white" data-testid={`preview-${lang}`}>
              <p className="text-xs text-navy-100">GharCare · {lang === "en" ? t.english : t.hindi}</p>
              <p className="text-sm font-semibold break-words">{text.title}</p>
              <p className="text-sm break-words text-navy-50">{text.body}</p>
            </div>
          );
        })}
      </aside>
    </div>
  );
}
