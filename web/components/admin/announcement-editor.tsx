"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { ANNOUNCE_LINE_MAX, ANNOUNCE_LINES_MAX, announcementView, DERIVED_LINES, type Announcement, type DerivedTemplates } from "@/lib/cms/announcement";
import { isBannerLink } from "@/lib/cms/banners";
import type { TokenValues } from "@/lib/cms/tokens";
import { sameJson } from "@/lib/cms/json";
import { fmt } from "@/lib/i18n/format";
import { saveAnnouncementAction } from "@/lib/actions/admin-promos";
import { errorText } from "@/components/admin/kit/use-runner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Banners → Announcement bar (AC-T22, 09 §7.13): up to 5 lines — the staff's own (both
 * languages, Insert token, optional link; Move up / down, Remove) and the two derived lines that
 * can be switched on — with a preview of the strip in both languages. Live when saved
 * (`cms.publish`); the server checks the lines again.
 */

type T = Messages["admin"]["announcement"];
type Line = { id: string; en: string; hi: string; link: string };
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const newId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** "lines.1.hi" → "Line 2 · हिंदी", "lines.0.tokensEn" → "Line 1 · Tokens · English". */
export function announcementFieldLabel(field: string, t: T): string {
  const [, n, what = ""] = field.split(".");
  const line = fmt(t.lineN, { n: Number(n) + 1 });
  if (what === "en" || what === "hi") return `${line} · ${what === "en" ? t.english : t.hindi}`;
  const lang = what.endsWith("Hi") ? t.hindi : t.english;
  const name = what.startsWith("tokens") ? t.tokens : t.placeholders;
  return `${line} · ${name} · ${lang}`;
}

export function AnnouncementEditor({
  value,
  loaded,
  templates,
  values,
  tokens,
  canSave,
  t,
  te,
}: {
  value: Announcement;
  loaded: string | null;
  templates: DerivedTemplates;
  values: Record<Locale, TokenValues>;
  tokens: { name: string; label: string }[];
  canSave: boolean;
  t: T;
  te: Messages["errors"];
}) {
  const initial = { lines: value.lines.map((l) => ({ ...l, link: l.link ?? "" })), derived: value.derived };
  const [lines, setLines] = useState<Line[]>(initial.lines);
  const [derived, setDerived] = useState<string[]>(initial.derived);
  // A save refreshes the page with the saved value and time: start from them.
  const [shown, setShown] = useState(loaded);
  if (shown !== loaded) {
    setShown(loaded);
    setLines(initial.lines);
    setDerived(initial.derived);
  }
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();

  const total = lines.length + derived.length;
  const full = total >= ANNOUNCE_LINES_MAX;
  const badLink = (l: Line) => l.link.trim() !== "" && !isBannerLink(l.link.trim());
  const set = (i: number, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    setNotice(null);
  };
  const move = (i: number, by: number) =>
    setLines((ls) => {
      const next = [...ls];
      const [line] = next.splice(i, 1);
      next.splice(i + by, 0, line!);
      return next;
    });
  const current = { lines: lines.map((l) => ({ ...l, link: l.link.trim() === "" ? null : l.link.trim() })), derived: DERIVED_LINES.filter((d) => derived.includes(d)) };

  function save() {
    if (lines.some(badLink)) {
      setNotice({ tone: "error", text: t.linkInvalid });
      return;
    }
    if (sameJson(current, value)) {
      setNotice({ tone: "success", text: t.nothingChanged });
      return;
    }
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await saveAnnouncementAction({ value: current, loaded });
        if (result.ok) setNotice({ tone: "success", text: t.saved });
        else if (result.code === "CONTENT_INCOMPLETE" && result.detail)
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => announcementFieldLabel(f, t)) });
        else setNotice({ tone: "error", text: errorText(result.code, te) });
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  const preview = (lang: Locale) => {
    const shownLines = announcementView({ lines: current.lines.map((l) => ({ ...l, link: isBannerLink(l.link ?? "") ? l.link : null })), derived: current.derived }, templates, values[lang], lang);
    return (
      <ul lang={lang} className="divide-y divide-white/10 rounded-md bg-navy-900 px-3 text-center text-sm text-white" data-testid={`announcement-preview-${lang}`}>
        {shownLines.length ? shownLines.map((l) => <li key={l.key} className="py-1.5">{l.text}</li>) : <li className="py-1.5 text-white/70">{t.previewEmpty}</li>}
      </ul>
    );
  };

  return (
    <form
      className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start"
      data-testid="announcement-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset className="min-w-0 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        <legend className="px-1 font-semibold">{t.ownLines}</legend>
        <p className="text-xs text-ink-muted">{fmt(t.ownHint, { max: ANNOUNCE_LINES_MAX })}</p>
        {lines.length === 0 ? <p className="text-sm text-ink-muted">{t.noLines}</p> : null}
        <ol className="space-y-3">
          {lines.map((line, i) => {
            const label = fmt(t.lineN, { n: i + 1 });
            return (
              <li key={line.id} className="space-y-2 rounded-md border border-border p-3" data-testid="announcement-line-form">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{label}</p>
                  <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="sm" aria-label={`${t.moveUp}: ${label}`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" aria-label={`${t.moveDown}: ${label}`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="text-red-600" aria-label={`${t.remove}: ${label}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {(["en", "hi"] as const).map((lang) => {
                    const id = `line-${line.id}-${lang}`;
                    const langName = lang === "en" ? t.english : t.hindi;
                    return (
                      <div key={lang} className="space-y-1 text-sm">
                        <label htmlFor={id} className="block font-semibold">
                          {label} · {langName}
                        </label>
                        <input id={id} lang={lang} value={line[lang]} maxLength={ANNOUNCE_LINE_MAX} onChange={(e) => set(i, { [lang]: e.target.value })} className={fieldClass} />
                        <div className="flex items-center justify-between gap-2">
                          <select
                            aria-label={`${t.insertToken} · ${label} · ${langName}`}
                            value=""
                            onChange={(e) => {
                              if (e.target.value) set(i, { [lang]: `${line[lang]}{{${e.target.value}}}`.slice(0, ANNOUNCE_LINE_MAX) });
                            }}
                            className="w-40 max-w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs"
                          >
                            <option value="">{t.insertToken}</option>
                            {tokens.map((tk) => (
                              <option key={tk.name} value={tk.name}>
                                {tk.label}
                              </option>
                            ))}
                          </select>
                          <span className="text-xs text-ink-muted tabular-nums">
                            {line[lang].length} / {ANNOUNCE_LINE_MAX}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="space-y-1 text-sm">
                  <label htmlFor={`line-${line.id}-link`} className="block font-semibold">
                    {label} · {t.link}
                  </label>
                  <input
                    id={`line-${line.id}-link`}
                    value={line.link}
                    placeholder="/services/ac-repair"
                    aria-invalid={badLink(line) || undefined}
                    aria-describedby={`line-${line.id}-link-hint`}
                    onChange={(e) => set(i, { link: e.target.value })}
                    className={fieldClass}
                  />
                  <p id={`line-${line.id}-link-hint`} className={cn("text-xs", badLink(line) ? "text-red-600" : "text-ink-muted")}>
                    {badLink(line) ? t.linkInvalid : t.linkHint}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="outline" size="sm" disabled={full} onClick={() => setLines((ls) => [...ls, { id: newId(), en: "", hi: "", link: "" }])}>
          <Plus aria-hidden="true" />
          {t.addLine}
        </Button>
      </fieldset>

      <fieldset className="min-w-0 space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
        <legend className="px-1 font-semibold">{t.derivedLines}</legend>
        <p className="text-xs text-ink-muted">{t.derivedHint}</p>
        {DERIVED_LINES.map((name) => {
          const on = derived.includes(name);
          const sample = announcementView({ lines: [], derived: [name] }, templates, values.en, "en")[0]?.text;
          return (
            <label key={name} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && full}
                onChange={() => setDerived((d) => (on ? d.filter((x) => x !== name) : [...d, name]))}
                className="mt-0.5 size-4 shrink-0 accent-navy-700"
              />
              <span>
                <span className="block font-semibold">{t.derived[name]}</span>
                <span className="block text-xs text-ink-muted">{sample ? fmt(t.today, { text: sample }) : t.notKnown}</span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <div className="space-y-2 xl:col-span-2">
        <p className="text-sm font-semibold">{t.preview}</p>
        {preview("en")}
        {preview("hi")}
      </div>

      {notice ? (
        <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm xl:col-span-2", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
          <p className="font-semibold">{notice.text}</p>
          {notice.fields ? (
            <ul className="mt-1 list-disc ps-5" data-testid="announcement-problems">
              {notice.fields.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {canSave ? (
        <Button type="submit" variant="cta" disabled={pending} className="justify-self-start xl:col-span-2">
          {pending ? t.saving : t.save}
        </Button>
      ) : (
        <p className="text-sm text-ink-muted xl:col-span-2">{t.readOnly}</p>
      )}
    </form>
  );
}
