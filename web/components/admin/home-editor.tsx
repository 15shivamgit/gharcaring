"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { HOME_ICONS, HOME_PAGE, missingLanguages, sectionDef, type BilingualData, type HomeSectionType, type TextField } from "@/lib/cms/home";
import type { MediaOption } from "@/lib/data/cms";
import { publishBlocksAction, restoreBlockVersionAction, saveBlockDraftAction } from "@/lib/actions/admin-cms";
import { errorText } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Home page (AC-T10, 09 §7.4): the sections (drag or arrows to reorder, show/hide), the
 * selected section's form in both languages, autosave of drafts (10 s after the last change, and
 * before Preview / Publish / Restore), Preview in a new tab, Publish with a note, and the section's
 * versions with Restore. The server checks every draft and publish again.
 */

export const AUTOSAVE_MS = 10_000;

type Status = "default" | "changed" | "live";
export type EditorSection = { type: HomeSectionType; sort: number; visible: boolean; data: BilingualData; loaded: string | null; status: Status };
export type EditorVersion = { id: string; when: string; note: string | null; by: string | null };
type T = Messages["admin"]["homeEditor"];
type Te = Messages["errors"];
type Item = Record<string, string>;
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";
const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

/** "how_it_works.steps.2.body" → "How it works: Step 3 · Text". */
export function problemLabel(problem: string, t: T): string {
  const [type, ...path] = problem.split(".");
  const section = t.sections[type as HomeSectionType] ?? type;
  const field = (key: string) => t.fields[`${type}_${key}` as keyof T["fields"]] ?? t.fields[key as keyof T["fields"]] ?? key;
  if (path.length === 3) return `${section}: ${fmt(t.item[path[0] as "items" | "steps"], { n: Number(path[1]) + 1 })} · ${field(path[2]!)}`;
  return `${section}: ${path[0] === "image" ? t.fields.imageAlt : field(path[0]!)}`;
}

export function HomeEditor({
  initial,
  revision,
  defaults,
  media,
  versions,
  canPublish,
  libraryHref,
  locale,
  t,
  te,
}: {
  initial: EditorSection[];
  revision: string;
  defaults: Record<HomeSectionType, BilingualData>;
  media: MediaOption[];
  versions: Partial<Record<HomeSectionType, EditorVersion[]>>;
  canPublish: boolean;
  libraryHref: string;
  locale: Locale;
  t: T;
  te: Te;
}) {
  const hydrated = useHydrated();
  const [sections, setSections] = useState(initial);
  const [dirty, setDirty] = useState<HomeSectionType[]>([]);
  const [selected, setSelected] = useState<HomeSectionType>(initial[0]!.type);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; text?: string }>({ state: "idle" });
  const [changes, setChanges] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<"publish" | "restore" | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [note, setNote] = useState("");
  const [dragged, setDragged] = useState<number | null>(null);

  // After a publish or restore the server sends new drafts: start from them.
  const [shown, setShown] = useState(revision);
  if (shown !== revision) {
    setShown(revision);
    setSections(initial);
    setDirty([]);
  }

  const sectionsRef = useRef(sections);
  const dirtyRef = useRef(dirty);
  const edits = useRef<Record<string, number>>({});
  const running = useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    sectionsRef.current = sections;
    dirtyRef.current = dirty;
  }, [sections, dirty]);

  const markDirty = (types: HomeSectionType[]) => {
    for (const type of types) edits.current[type] = (edits.current[type] ?? 0) + 1;
    setDirty((d) => [...new Set([...d, ...types])]);
    setChanges((c) => c + 1);
    setNotice(null);
  };

  const saveAll = useCallback(async (): Promise<boolean> => {
    // One save at a time; a second caller waits for it, then saves what is still pending.
    while (running.current) await running.current;
    if (dirtyRef.current.length === 0) return true;
    const work = (async () => {
      setSave({ state: "saving" });
      for (const type of dirtyRef.current) {
        const section = sectionsRef.current.find((s) => s.type === type)!;
        const sent = edits.current[type];
        const result = await saveBlockDraftAction({ page: HOME_PAGE, type, content: { sort: section.sort, visible: section.visible, data: section.data }, loaded: section.loaded });
        if (!result.ok) {
          setSave({ state: "error", text: errorText(result.code, te) });
          return false;
        }
        const { updatedAt } = result.value;
        sectionsRef.current = sectionsRef.current.map((s) => (s.type === type ? { ...s, loaded: updatedAt, status: "changed" } : s));
        setSections((all) => all.map((s) => (s.type === type ? { ...s, loaded: updatedAt, status: "changed" } : s)));
        // Changed again while saving: it stays pending for the next save.
        if (edits.current[type] === sent) {
          dirtyRef.current = dirtyRef.current.filter((d) => d !== type);
          setDirty((d) => d.filter((x) => x !== type));
        }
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
  }, [locale, t, te]);

  useEffect(() => {
    if (changes === 0) return;
    const timer = setTimeout(() => void saveAll(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [changes, saveAll]);

  function update(type: HomeSectionType, change: (data: BilingualData) => BilingualData) {
    setSections((all) => all.map((s) => (s.type === type ? { ...s, data: change(s.data) } : s)));
    markDirty([type]);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= sections.length || from === to) return;
    const next = [...sections];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    const moved = next.filter((s, i) => s.sort !== i).map((s) => s.type);
    setSections(next.map((s, i) => (s.sort === i ? s : { ...s, sort: i })));
    markDirty(moved);
  }

  function toggle(type: HomeSectionType) {
    setSections((all) => all.map((s) => (s.type === type ? { ...s, visible: !s.visible } : s)));
    markDirty([type]);
  }

  async function preview(event: MouseEvent<HTMLAnchorElement>) {
    if (dirtyRef.current.length === 0) return;
    event.preventDefault();
    const href = event.currentTarget.href;
    if (await saveAll()) window.open(href, "_blank", "noopener");
  }

  async function publish() {
    setBusy("publish");
    setNotice(null);
    try {
      if (!(await saveAll())) return;
      const result = await publishBlocksAction(HOME_PAGE, note);
      if (result.ok) {
        setPublishing(false);
        setNote("");
        setNotice({ tone: "success", text: result.value ? t.published : t.nothingToPublish });
      } else if (result.code === "CONTENT_INCOMPLETE" && "detail" in result && result.detail) {
        setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((p) => problemLabel(p, t)) });
      } else {
        setNotice({ tone: "error", text: errorText(result.code, te) });
      }
    } catch {
      setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setBusy(null);
    }
  }

  async function restore(id: string) {
    setBusy("restore");
    setNotice(null);
    try {
      if (!(await saveAll())) return;
      const result = await restoreBlockVersionAction(id);
      setNotice(result.ok ? { tone: "success", text: t.restored } : { tone: "error", text: errorText(result.code, te) });
    } catch {
      setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
    } finally {
      setBusy(null);
    }
  }

  const current = sections.find((s) => s.type === selected)!;
  const def = sectionDef(selected)!;
  const indicator =
    save.state === "saving" ? t.saving : save.state === "error" ? save.text : dirty.length ? t.unsaved : save.state === "saved" ? save.text : null;

  return (
    <div className="space-y-4" data-testid="home-editor">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-(--radius-lg) border border-border bg-surface p-3">
        {/* The save state and the preview hint share the bar's left side (the state is empty until
            something changes), so the hint needs no row of its own. */}
        <div className="min-w-0 flex-1 basis-60 space-y-0.5">
          <p role={save.state === "error" ? "alert" : "status"} className={cn("text-sm font-semibold", save.state === "error" ? "text-red-600" : "text-ink-muted")} data-testid="save-state">
            {indicator}
          </p>
          <p className="text-xs text-ink-muted">{canPublish ? t.previewHint : t.noPublish}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!hydrated || save.state === "saving"} onClick={() => void saveAll()}>
            {t.saveNow}
          </Button>
          {(["en", "hi"] as const).map((lang) => (
            <a
              key={lang}
              href={`/api/cms/preview?path=/${lang}`}
              target="_blank"
              rel="noopener"
              onClick={(event) => void preview(event)}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-surface px-4 text-sm font-semibold text-navy-700 hover:bg-navy-50"
            >
              <Eye aria-hidden="true" className="size-4" />
              {lang === "en" ? t.previewEn : t.previewHi}
            </a>
          ))}
          {canPublish ? (
            <Button
              size="sm"
              disabled={!hydrated || busy !== null}
              onClick={() => {
                setNotice(null);
                setPublishing(true);
              }}
            >
              {t.publish}
            </Button>
          ) : null}
        </div>
      </div>
      {notice && !publishing ? (
        <div className="space-y-1">
          <FormMessage tone={notice.tone}>{notice.text}</FormMessage>
          {notice.fields ? (
            <ul className="list-disc ps-6 text-sm text-red-600" data-testid="publish-problems">
              {notice.fields.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <section aria-labelledby="home-sections-title" className="space-y-2 lg:sticky lg:top-20 lg:self-start">
          <h2 id="home-sections-title" className="font-semibold">
            {t.sectionsLabel}
          </h2>
          <p className="text-xs text-ink-muted">{t.dragHint}</p>
          <ol className="space-y-1" data-testid="home-sections">
            {sections.map((s, i) => {
              const name = t.sections[s.type];
              return (
                <li
                  key={s.type}
                  draggable
                  onDragStart={() => setDragged(i)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => {
                    if (dragged !== null) move(dragged, i);
                    setDragged(null);
                  }}
                  data-type={s.type}
                  className={cn("flex items-center gap-1 rounded-[10px] border bg-surface p-1", s.type === selected ? "border-navy-700" : "border-border")}
                >
                  <GripVertical aria-hidden="true" className="size-4 shrink-0 cursor-grab text-ink-subtle" />
                  <button type="button" aria-current={s.type === selected ? "true" : undefined} onClick={() => setSelected(s.type)} className="min-w-0 flex-1 px-1 py-1 text-left">
                    <span className={cn("block truncate text-sm font-semibold", !s.visible && "text-ink-muted line-through")}>{name}</span>
                    <span className="block text-xs text-ink-muted">{t.status[s.status]}</span>
                  </button>
                  <button type="button" aria-label={fmt(t.moveUp, { name })} disabled={i === 0} onClick={() => move(i, i - 1)} className="grid size-8 place-items-center rounded-md text-navy-700 hover:bg-navy-50 disabled:opacity-30">
                    <ArrowUp aria-hidden="true" className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={fmt(t.moveDown, { name })}
                    disabled={i === sections.length - 1}
                    onClick={() => move(i, i + 1)}
                    className="grid size-8 place-items-center rounded-md text-navy-700 hover:bg-navy-50 disabled:opacity-30"
                  >
                    <ArrowDown aria-hidden="true" className="size-4" />
                  </button>
                  <button type="button" aria-label={fmt(t.showOnPage, { name })} aria-pressed={s.visible} onClick={() => toggle(s.type)} className="grid size-8 place-items-center rounded-md text-navy-700 hover:bg-navy-50">
                    {s.visible ? <Eye aria-hidden="true" className="size-4" /> : <EyeOff aria-hidden="true" className="size-4" />}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="home-section-form" className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="section-form">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 id="home-section-form" className="text-lg font-bold">
              {t.sections[selected]}
            </h2>
            <Button variant="ghost" size="sm" onClick={() => update(selected, () => structuredClone(defaults[selected]))}>
              <RotateCcw aria-hidden="true" />
              {t.backToDefault}
            </Button>
          </div>
          {def.kind === "auto" ? <p className="text-sm text-ink-muted">{t.autoNotes[selected as keyof T["autoNotes"]]}</p> : null}

          {def.texts.map((field) => (
            <Bilingual key={field.key} type={selected} field={field} data={current.data} t={t} onChange={(key, value) => update(selected, (d) => ({ ...d, [key]: value }))} />
          ))}

          {def.image ? <ImagePicker value={String(current.data.imageId ?? "")} media={media} libraryHref={libraryHref} t={t} onChange={(id) => update(selected, (d) => ({ ...d, imageId: id }))} /> : null}

          {def.list ? (
            <div className="space-y-3">
              {(current.data[def.list.key] as Item[]).map((item, i) => {
                const list = def.list!;
                const label = fmt(t.item[list.key], { n: i + 1 });
                const setItem = (change: Item) => update(selected, (d) => ({ ...d, [list.key]: (d[list.key] as Item[]).map((it, j) => (j === i ? { ...it, ...change } : it)) }));
                return (
                  <fieldset key={i} className="space-y-3 rounded-[10px] border border-border p-3">
                    <legend className="px-1 text-sm font-semibold">{label}</legend>
                    <label className="block space-y-1 text-sm">
                      <span className="font-semibold">{fmt(t.iconOf, { item: label })}</span>
                      <select value={item.icon} onChange={(e) => setItem({ icon: e.target.value })} className={fieldClass}>
                        {HOME_ICONS.map((icon) => (
                          <option key={icon} value={icon}>
                            {t.icons[icon]}
                          </option>
                        ))}
                      </select>
                    </label>
                    {list.texts.map((field) => (
                      <Bilingual key={field.key} type={selected} field={field} data={item} prefix={label} t={t} onChange={(key, value) => setItem({ [key]: value })} />
                    ))}
                    {(current.data[list.key] as Item[]).length > list.min ? (
                      <Button variant="ghost" size="sm" className="text-red-600" onClick={() => update(selected, (d) => ({ ...d, [list.key]: (d[list.key] as Item[]).filter((_, j) => j !== i) }))}>
                        <Trash2 aria-hidden="true" />
                        {fmt(t.removeItem, { item: label })}
                      </Button>
                    ) : null}
                  </fieldset>
                );
              })}
              {(current.data[def.list.key] as Item[]).length < def.list.max ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => update(selected, (d) => ({ ...d, [def.list!.key]: [...(d[def.list!.key] as Item[]), { icon: HOME_ICONS[0], ...Object.fromEntries(def.list!.texts.flatMap((f) => [[`${f.key}En`, ""], [`${f.key}Hi`, ""]])) }] }))}
                >
                  <Plus aria-hidden="true" />
                  {t.addItem}
                </Button>
              ) : null}
            </div>
          ) : null}

          {missingLanguages(def, current.data).length ? <p className="text-sm font-semibold text-amber-800">{t.missingSummary}</p> : null}

          <Versions versions={versions[selected] ?? []} busy={busy !== null} t={t} onRestore={(id) => void restore(id)} />
        </section>
      </div>

      <Sheet open={publishing} onClose={() => setPublishing(false)} title={t.publishTitle} closeLabel={t.close}>
        <p className="text-sm">{t.publishBody}</p>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold">{t.note}</span>
          <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className={fieldClass} />
        </label>
        {notice && publishing ? (
          <div className="space-y-1">
            <FormMessage tone={notice.tone}>{notice.text}</FormMessage>
            {notice.fields ? (
              <ul className="list-disc ps-6 text-sm text-red-600" data-testid="publish-problems">
                {notice.fields.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2">
          <Button block disabled={busy !== null} onClick={() => void publish()}>
            {busy === "publish" ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.confirmPublish}
          </Button>
          <Button block variant="ghost" onClick={() => setPublishing(false)}>
            {t.cancel}
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function Bilingual({
  type,
  field,
  data,
  prefix,
  t,
  onChange,
}: {
  type: HomeSectionType;
  field: TextField;
  data: Record<string, unknown>;
  prefix?: string;
  t: T;
  onChange: (key: string, value: string) => void;
}) {
  const base = t.fields[`${type}_${field.key}` as keyof T["fields"]] ?? t.fields[field.key as keyof T["fields"]];
  const label = prefix ? `${prefix} · ${base}` : base;
  const en = String(data[`${field.key}En`] ?? "");
  const hi = String(data[`${field.key}Hi`] ?? "");
  const hint = filled(en) && !filled(hi) ? t.missingHindi : filled(hi) && !filled(en) ? t.missingEnglish : !filled(en) && !filled(hi) ? t.usesDefault : null;
  const Input = field.multiline ? "textarea" : "input";
  return (
    <div className="space-y-1">
      <div className="grid gap-2 md:grid-cols-2">
        {(["En", "Hi"] as const).map((lang) => (
          <label key={lang} className="block space-y-1 text-sm">
            <span className="font-semibold">{fmt(lang === "En" ? t.inEnglish : t.inHindi, { label })}</span>
            <Input
              value={lang === "En" ? en : hi}
              maxLength={field.max}
              lang={lang === "En" ? "en" : "hi"}
              {...(field.multiline ? { rows: 3 } : {})}
              onChange={(e) => onChange(`${field.key}${lang}`, e.target.value)}
              className={fieldClass}
            />
          </label>
        ))}
      </div>
      {hint ? <p className={cn("text-xs", hint === t.usesDefault ? "text-ink-muted" : "font-semibold text-amber-800")}>{hint}</p> : null}
    </div>
  );
}

function ImagePicker({ value, media, libraryHref, t, onChange }: { value: string; media: MediaOption[]; libraryHref: string; t: T; onChange: (id: string) => void }) {
  const picked = media.find((m) => m.id === value);
  return (
    <div className="space-y-2">
      <label className="block space-y-1 text-sm">
        <span className="font-semibold">{t.fields.image}</span>
        <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
          <option value="">{t.noImage}</option>
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {picked ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail of a library image */}
          <img src={`/api/files/${picked.id}`} alt={picked.altEn} width={96} height={Math.round((96 * picked.height) / picked.width)} className="rounded-md border border-border" />
          {picked.altEn ? null : <p className="text-xs font-semibold text-amber-800">{t.imageNoAlt}</p>}
        </div>
      ) : null}
      <p className="text-xs text-ink-muted">
        {t.imageHint}{" "}
        <Link href={libraryHref} className="font-semibold text-navy-700 hover:underline">
          {t.openLibrary}
        </Link>
      </p>
    </div>
  );
}

function Versions({ versions, busy, t, onRestore }: { versions: EditorVersion[]; busy: boolean; t: T; onRestore: (id: string) => void }) {
  return (
    <div className="space-y-2 border-t border-border pt-3" data-testid="section-versions">
      <h3 className="text-sm font-semibold">{t.versions}</h3>
      {versions.length ? (
        <ul className="divide-y divide-border text-sm">
          {versions.map((v, i) => (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {v.when}
                {i === 0 ? <span className="ms-2 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">{t.liveVersion}</span> : null}
                {v.by ? <span className="block text-xs text-ink-muted">{fmt(t.by, { name: v.by })}</span> : null}
                {v.note ? <span className="block text-xs text-ink-muted">{v.note}</span> : null}
              </span>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onRestore(v.id)} aria-label={`${t.restore}: ${v.when}`}>
                {t.restore}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">{t.noVersions}</p>
      )}
    </div>
  );
}
