"use client";

import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { BadgeCheck, CalendarClock, Loader2, RotateCcw, Undo2 } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import type { PageContent } from "@/lib/db/schema/cms";
import type { CmsPageType } from "@/lib/db/schema/enums";
import type { FieldDiff } from "@/lib/cms/diff";
import { PLACEHOLDER_PROBLEMS, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX } from "@/lib/cms/pages";
import type { TokenValues } from "@/lib/cms/tokens";
import {
  markLegalReviewedAction,
  publishPageAction,
  restorePageVersionAction,
  savePageDraftAction,
  schedulePageAction,
  unschedulePageAction,
} from "@/lib/actions/admin-cms";
import { errorText } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { MarkdownField, type InsertItem } from "@/components/admin/markdown-field";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Pages → one page (AC-T11, 09 §7.3): title, Markdown body and SEO in English and Hindi,
 * autosave of the draft (10 s after the last change, and before Preview / Publish / Schedule /
 * Restore) with the `updatedAt` lock, Publish now or at a time, "Requires users to re-accept" for
 * legal pages, and the versions with their changes and Restore. The server checks everything again.
 * AC-T24 (§7.8): live tokens (Insert menu, preview with today's values, problems under each body),
 * Reset to default for fixed pages, "Publish anyway" over placeholders (super_admin on staging),
 * and "Legal reviewed on <date> by <name>" on legal versions.
 */

export const AUTOSAVE_MS = 10_000;

type T = Messages["admin"]["pageEditor"];
type Te = Messages["errors"];
export type PageStatus = "default" | "changed" | "live";
export type EditorDraft = Required<PageContent>;
export type LegalReview = { name: string; on: string; onText: string };
export type PageVersionView = { id: string; when: string; note: string | null; by: string | null; reconsent: boolean; changes: FieldDiff[]; review: LegalReview | null };
export type PageSchedule = { when: string; by: string | null; note: string | null; reconsent: boolean };
type Notice = { tone: "error" | "success"; text: string; fields?: string[]; override?: boolean };
const isPlaceholderProblem = (p: string) => (PLACEHOLDER_PROBLEMS as readonly string[]).includes(p);

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";
const LANGS = [
  { key: "En", lang: "en" },
  { key: "Hi", lang: "hi" },
] as const;

/** A `datetime-local` value read as India time → ISO, or null when empty or not in the future. */
export function scheduleIso(value: string, now = Date.now()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const iso = `${value}:00+05:30`;
  return Date.parse(iso) > now ? iso : null;
}

/** "bodyHi" → "Body · हिंदी". */
export function fieldLabel(field: string, t: T): string {
  const lang = field.endsWith("Hi") ? t.hindi : t.english;
  const name = t.fields[field.slice(0, -2) as keyof T["fields"]] ?? field;
  return `${name} · ${lang}`;
}

export function PageEditor({
  slug,
  fixed,
  initialType,
  initial,
  loaded: initialLoaded,
  status: initialStatus,
  revision,
  schedule,
  versions,
  canPublish,
  previewHrefs,
  values,
  insert,
  defaults = null,
  canOverride = false,
  today,
  locale,
  t,
  te,
}: {
  slug: string;
  fixed: boolean;
  initialType: CmsPageType;
  initial: EditorDraft;
  loaded: string | null;
  status: PageStatus;
  revision: string;
  schedule: PageSchedule | null;
  versions: PageVersionView[];
  canPublish: boolean;
  previewHrefs: Record<"en" | "hi", string>;
  /** Today's token values per language and the Insert menu (AC-T24). */
  values: Record<"en" | "hi", TokenValues>;
  insert: InsertItem[];
  /** A fixed page's default text (Reset to default). */
  defaults?: EditorDraft | null;
  canOverride?: boolean;
  /** Today in India (YYYY-MM-DD): the review date's default and latest. */
  today: string;
  locale: Locale;
  t: T;
  te: Te;
}) {
  const hydrated = useHydrated();
  const [draft, setDraft] = useState(initial);
  const [type, setType] = useState(initialType);
  const [status, setStatus] = useState(initialStatus);
  const [dirty, setDirty] = useState(false);
  const [changes, setChanges] = useState(0);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; text?: string }>({ state: "idle" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<"publish" | "schedule" | "unschedule" | "restore" | "review" | null>(null);
  const [note, setNote] = useState("");
  const [reconsent, setReconsent] = useState(false);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [reviewer, setReviewer] = useState("");
  const [reviewedOn, setReviewedOn] = useState(today);

  // After a publish, schedule or restore the server sends the page again: start from it.
  const [shown, setShown] = useState(revision);
  if (shown !== revision) {
    setShown(revision);
    setDraft(initial);
    setType(initialType);
    setStatus(initialStatus);
    setDirty(false);
  }

  const state = useRef({ draft, type, loaded: initialLoaded, dirty, edits: 0 });
  const running = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    state.current.draft = draft;
    state.current.type = type;
    state.current.dirty = dirty;
  }, [draft, type, dirty]);
  useEffect(() => {
    state.current.loaded = initialLoaded;
  }, [initialLoaded, revision]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    while (running.current) await running.current;
    if (!state.current.dirty) return true;
    const work = (async () => {
      setSave({ state: "saving" });
      const sent = state.current.edits;
      const result = await savePageDraftAction({ slug, type: state.current.type, content: state.current.draft, loaded: state.current.loaded });
      if (!result.ok) {
        setSave({ state: "error", text: errorText(result.code, te) });
        return false;
      }
      state.current.loaded = result.value.updatedAt;
      setStatus("changed");
      // Changed again while saving: it stays pending for the next save.
      if (state.current.edits === sent) {
        state.current.dirty = false;
        setDirty(false);
      }
      setSave({ state: "saved", text: fmt(t.savedAt, { time: new Date().toLocaleTimeString(locale === "hi" ? "hi-IN" : "en-IN", { hour: "numeric", minute: "2-digit" }) }) });
      return true;
    })();
    running.current = work;
    try {
      return await work;
    } catch {
      setSave({ state: "error", text: navigator.onLine ? te.generic : te.network });
      return false;
    } finally {
      running.current = null;
    }
  }, [slug, locale, t, te]);

  useEffect(() => {
    if (changes === 0) return;
    const timer = setTimeout(() => void saveNow(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [changes, saveNow]);

  function edited() {
    state.current.edits++;
    state.current.dirty = true;
    setDirty(true);
    setChanges((c) => c + 1);
    setNotice(null);
  }

  function set(field: keyof EditorDraft, value: string) {
    setDraft((d) => ({ ...d, [field]: value }));
    edited();
  }

  async function preview(event: MouseEvent<HTMLAnchorElement>) {
    if (!state.current.dirty) return;
    event.preventDefault();
    const href = event.currentTarget.href;
    if (await saveNow()) window.open(href, "_blank", "noopener");
  }

  /** Runs a server step after saving, and shows what came back. */
  async function step(kind: NonNullable<typeof busy>, work: () => Promise<{ ok: true; value: unknown } | { ok: false; code: string; detail?: string }>, success: (value: unknown) => string) {
    setBusy(kind);
    setNotice(null);
    try {
      if (!(await saveNow())) return;
      const result = await work();
      if (result.ok) {
        setNotice({ tone: "success", text: success(result.value) });
        setNote("");
        setReconsent(false);
        setAt("");
        setWhen("now");
        setReviewing(null);
      } else if (result.code === "CONTENT_INCOMPLETE" && "detail" in result && result.detail) {
        const problems = result.detail.split(",");
        // Only placeholders left: a super_admin on staging may publish anyway (never a schedule).
        const override = canOverride && kind === "publish" && problems.every(isPlaceholderProblem);
        setNotice({ tone: "error", text: t.incomplete, fields: problems.map((f) => fieldLabel(f, t)), override });
      } else {
        setNotice({ tone: "error", text: errorText(result.code, te) });
      }
    } catch {
      setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setBusy(null);
    }
  }

  function publish() {
    if (when === "later") {
      const iso = scheduleIso(at);
      if (!iso) {
        setNotice({ tone: "error", text: t.pickFuture });
        return;
      }
      return step("schedule", () => schedulePageAction({ slug, at: iso, note, reconsent: type === "legal" && reconsent }), () => t.scheduledDone);
    }
    return step("publish", () => publishPageAction(slug, note, type === "legal" && reconsent), (count) => (count ? t.published : t.nothingToPublish));
  }

  function publishAnyway() {
    return step("publish", () => publishPageAction(slug, note, type === "legal" && reconsent, true), () => t.publishedAnyway);
  }

  function resetToDefault() {
    setDraft(defaults!);
    edited();
    setNotice({ tone: "success", text: t.resetDone });
  }

  function saveReview(versionId: string) {
    return step("review", () => markLegalReviewedAction({ versionId, name: reviewer, on: reviewedOn }), () => t.reviewSaved);
  }

  const indicator = save.state === "saving" ? t.saving : save.state === "error" ? save.text : dirty ? t.unsaved : save.state === "saved" ? save.text : null;
  const chip = schedule ? fmt(t.status.scheduled, { when: schedule.when }) : t.status[status];

  return (
    <div className="space-y-4" data-testid="page-editor">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--radius-lg) border border-border bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", status === "live" && !schedule ? "bg-green-50 text-green-700" : "bg-orange-50 text-orange-700")} data-testid="page-status">
            {chip}
          </span>
          <p role={save.state === "error" ? "alert" : "status"} className={cn("text-sm font-semibold", save.state === "error" ? "text-red-600" : "text-ink-muted")} data-testid="save-state">
            {indicator}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {defaults ? (
            <Button variant="ghost" size="sm" disabled={!hydrated} onClick={resetToDefault}>
              <Undo2 aria-hidden="true" className="size-4" />
              {t.resetDefault}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" disabled={!hydrated || save.state === "saving"} onClick={() => void saveNow()}>
            {t.saveNow}
          </Button>
          {(["en", "hi"] as const).map((lang) => (
            <a key={lang} href={previewHrefs[lang]} target="_blank" rel="noopener" onClick={preview} className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-semibold text-navy-700 hover:border-navy-700">
              {lang === "en" ? t.previewEn : t.previewHi}
            </a>
          ))}
        </div>
      </div>

      {notice ? (
        <FormMessage tone={notice.tone}>
          {notice.text}
          {notice.fields ? (
            <ul className="mt-1 list-disc ps-5" data-testid="incomplete-fields">
              {notice.fields.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
          {notice.override ? (
            <span className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void publishAnyway()} data-testid="publish-anyway">
                {t.publishAnyway}
              </Button>
              <span className="text-xs">{t.publishAnywayHint}</span>
            </span>
          ) : null}
        </FormMessage>
      ) : null}

      {/* Typing before hydration would be lost when React restores the draft. */}
      <fieldset disabled={!hydrated} className="min-w-0 space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4">
        {fixed ? (
          <p className="text-sm text-ink-muted">{fmt(t.typeFixed, { type: t.types[type] })}</p>
        ) : (
          <label className="flex max-w-xs flex-col gap-1.5 text-sm font-semibold">
            {t.type}
            <select value={type} onChange={(e) => (setType(e.target.value as CmsPageType), edited())} className={fieldClass}>
              <option value="info">{t.types.info}</option>
              <option value="legal">{t.types.legal}</option>
            </select>
          </label>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {LANGS.map(({ key, lang }) => (
            <div key={key} className="space-y-4" data-testid={`page-${lang}`}>
              <h2 className="text-sm font-bold tracking-wide text-ink-muted uppercase">{key === "En" ? t.english : t.hindi}</h2>
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                {t.fields.title}
                <input lang={lang} value={draft[`title${key}`]} maxLength={120} onChange={(e) => set(`title${key}`, e.target.value)} className={fieldClass} />
              </label>
              <MarkdownField label={t.fields.body} lang={lang} value={draft[`body${key}`]} onChange={(v) => set(`body${key}`, v)} insert={insert} values={values[lang]} t={t.markdown} />
              <details className="rounded-md border border-border p-3">
                <summary className="cursor-pointer text-sm font-semibold">{t.seo}</summary>
                <div className="mt-3 space-y-3">
                  <Counted label={t.fields.seoTitle} lang={lang} value={draft[`seoTitle${key}`]} max={SEO_TITLE_MAX} hardMax={70} onChange={(v) => set(`seoTitle${key}`, v)} t={t} />
                  <Counted label={t.fields.seoDescription} lang={lang} value={draft[`seoDescription${key}`]} max={SEO_DESCRIPTION_MAX} hardMax={160} area onChange={(v) => set(`seoDescription${key}`, v)} t={t} />
                </div>
              </details>
            </div>
          ))}
        </div>
      </fieldset>

      {canPublish ? (
        <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="publish-panel">
          <h2 className="font-semibold">{t.publishTitle}</h2>
          {schedule ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-orange-50 p-3 text-sm text-orange-700" data-testid="page-schedule">
              <p className="flex items-center gap-2 font-semibold">
                <CalendarClock aria-hidden="true" className="size-4" />
                {fmt(t.scheduledFor, { when: schedule.when, by: schedule.by ?? "—" })}
                {schedule.reconsent ? ` · ${t.reconsentShort}` : ""}
              </p>
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void step("unschedule", () => unschedulePageAction(slug), () => t.unscheduled)}>
                {t.unschedule}
              </Button>
            </div>
          ) : null}
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t.note}
            <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={fieldClass} />
          </label>
          {type === "legal" ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={reconsent} onChange={(e) => setReconsent(e.target.checked)} className="mt-0.5 size-4 accent-navy-700" />
              <span>
                <span className="font-semibold">{t.reconsent}</span>
                <span className="block text-ink-muted">{slug === "partner-terms" ? t.reconsentPartners : t.reconsentHint}</span>
              </span>
            </label>
          ) : null}
          <fieldset className="flex flex-wrap items-center gap-4 text-sm">
            <legend className="sr-only">{t.when}</legend>
            {(["now", "later"] as const).map((w) => (
              <label key={w} className="flex items-center gap-2">
                <input type="radio" name="when" checked={when === w} onChange={() => setWhen(w)} className="size-4 accent-navy-700" />
                {w === "now" ? t.publishNow : t.publishLater}
              </label>
            ))}
            {when === "later" ? (
              <input type="datetime-local" aria-label={t.atLabel} value={at} onChange={(e) => setAt(e.target.value)} className={cn(fieldClass, "w-auto")} />
            ) : null}
          </fieldset>
          <Button disabled={!hydrated || busy !== null} onClick={() => void publish()} data-testid="page-publish">
            {busy === "publish" || busy === "schedule" ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
            {when === "later" ? t.schedule : t.publish}
          </Button>
        </section>
      ) : null}

      <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="page-versions">
        <h2 className="font-semibold">{t.versions}</h2>
        {versions.length === 0 ? <p className="text-sm text-ink-muted">{t.noVersions}</p> : null}
        <ul className="divide-y divide-border">
          {versions.map((v) => (
            <li key={v.id} className="space-y-2 py-3 first:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <p className="font-semibold">
                    {v.when} · {v.by ?? "—"}
                    {v.reconsent ? <span className="ms-2 rounded-full bg-navy-50 px-2 py-0.5 text-xs text-navy-700">{t.reconsentShort}</span> : null}
                  </p>
                  {v.note ? <p className="text-ink-muted">{v.note}</p> : null}
                  {type === "legal" && v.review ? (
                    <p className="flex items-center gap-1 text-green-700" data-testid="legal-reviewed">
                      <BadgeCheck aria-hidden="true" className="size-4" />
                      {fmt(t.legalReviewed, { date: v.review.onText, name: v.review.name })}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {type === "legal" && canPublish ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-expanded={reviewing === v.id}
                      onClick={() => {
                        setReviewing(reviewing === v.id ? null : v.id);
                        setReviewer(v.review?.name ?? "");
                        setReviewedOn(v.review?.on ?? today);
                      }}
                    >
                      {t.markReviewed}
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" aria-expanded={open === v.id} onClick={() => setOpen(open === v.id ? null : v.id)}>
                    {t.changes}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void step("restore", () => restorePageVersionAction(v.id), () => t.restored)}>
                    <RotateCcw aria-hidden="true" className="size-4" />
                    {t.restore}
                  </Button>
                </div>
              </div>
              {reviewing === v.id ? (
                <form
                  className="flex flex-wrap items-end gap-3 rounded-md bg-bg p-3"
                  data-testid="review-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveReview(v.id);
                  }}
                >
                  <label className="flex flex-col gap-1.5 text-sm font-semibold">
                    {t.reviewerName}
                    <input value={reviewer} required maxLength={120} onChange={(e) => setReviewer(e.target.value)} className={fieldClass} />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-semibold">
                    {t.reviewedOn}
                    <input type="date" value={reviewedOn} max={today} required onChange={(e) => setReviewedOn(e.target.value)} className={fieldClass} />
                  </label>
                  <Button type="submit" size="sm" disabled={busy !== null}>
                    {t.saveReview}
                  </Button>
                </form>
              ) : null}
              {open === v.id ? <Changes changes={v.changes} t={t} /> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Counted({
  label,
  lang,
  value,
  max,
  hardMax,
  area,
  onChange,
  t,
}: {
  label: string;
  lang: string;
  value: string;
  max: number;
  hardMax: number;
  area?: boolean;
  onChange: (v: string) => void;
  t: T;
}) {
  const id = useId();
  const over = value.trim().length > max;
  const Field = area ? "textarea" : "input";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <Field
        id={id}
        lang={lang}
        value={value}
        maxLength={hardMax}
        rows={area ? 3 : undefined}
        aria-invalid={over || undefined}
        aria-describedby={`${id}-count`}
        onChange={(e) => onChange(e.target.value)}
        className={fieldClass}
      />
      <span id={`${id}-count`} className={cn("text-xs", over ? "text-red-600" : "text-ink-muted")}>
        {fmt(t.count, { n: value.trim().length, max })}
      </span>
    </div>
  );
}

/** One version's changes: each changed field with its lines added (+) and removed (−). */
function Changes({ changes, t }: { changes: FieldDiff[]; t: T }) {
  if (changes.length === 0) return <p className="text-sm text-ink-muted">{t.noChanges}</p>;
  return (
    <div className="space-y-3" data-testid="version-changes">
      {changes.map((c) => (
        <div key={c.field} className="space-y-1">
          <p className="text-xs font-bold text-ink-muted">{fieldLabel(c.field, t)}</p>
          <pre className="overflow-x-auto rounded-md border border-border bg-bg p-2 font-mono text-xs leading-relaxed whitespace-pre-wrap">
            {c.lines.map((line, i) => (
              <span
                key={i}
                className={cn("block", line.op === "add" ? "bg-green-50 text-green-700" : line.op === "del" ? "bg-red-50 text-red-600 line-through" : "text-ink-muted")}
              >
                {line.op === "add" ? "+ " : line.op === "del" ? "− " : "  "}
                {line.text || " "}
              </span>
            ))}
          </pre>
        </div>
      ))}
    </div>
  );
}
