"use client";

import { useState, useTransition } from "react";
import { Pencil, Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { bannerText, isBannerLink, istInputToIso, istInputValue } from "@/lib/cms/banners";
import { SLIDE_CTA_MAX, SLIDE_SUBTITLE_MAX, SLIDE_TITLE_MAX, type SlideState } from "@/lib/cms/hero-slides";
import type { TokenValues } from "@/lib/cms/tokens";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { deleteHeroSlideAction, reorderHeroSlidesAction, saveHeroSlideAction } from "@/lib/actions/admin-hero-slides";
import { errorText } from "@/components/admin/kit/use-runner";
import { SortableList } from "@/components/admin/kit/sortable-list";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Hero slides (AC-T18, 09 §7.3 "How AC-T18 builds it"): the slides in their order (drag
 * or Move up / down, saved at once), and one form below for a new slide or the one being edited,
 * with a preview in both languages. A slide that is not live is a draft; "Live on the website"
 * publishes it (checked on the server first). The page shows the first 4 live slides.
 */

type T = Messages["admin"]["slides"];
type Errors = Messages["errors"];

export type AdminSlideView = {
  id: string;
  titleEn: string;
  titleHi: string;
  subtitleEn: string;
  subtitleHi: string;
  ctaLabelEn: string;
  ctaLabelHi: string;
  link: string | null;
  desktopAssetId: string | null;
  mobileAssetId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  isPublished: boolean;
  updatedAt: string;
  state: SlideState;
  hidden: boolean;
};

export type SlideImageOption = { id: string; name: string; width: number; height: number; altEn: string };

type TextKey = "titleEn" | "titleHi" | "subtitleEn" | "subtitleHi" | "ctaLabelEn" | "ctaLabelHi";
type Draft = Record<TextKey, string> & { link: string; desktopAssetId: string; mobileAssetId: string; starts: string; ends: string; isPublished: boolean };
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";
const empty: Draft = { titleEn: "", titleHi: "", subtitleEn: "", subtitleHi: "", ctaLabelEn: "", ctaLabelHi: "", link: "", desktopAssetId: "", mobileAssetId: "", starts: "", ends: "", isPublished: false };
const STATE_CHIP: Record<SlideState, string> = {
  live: "bg-green-50 text-green-700",
  scheduled: "bg-blue-50 text-blue-600",
  draft: "bg-amber-100 text-amber-800",
  ended: "bg-bg text-ink-muted",
};
const TEXTS: { base: "title" | "subtitle" | "ctaLabel"; max: number }[] = [
  { base: "title", max: SLIDE_TITLE_MAX },
  { base: "subtitle", max: SLIDE_SUBTITLE_MAX },
  { base: "ctaLabel", max: SLIDE_CTA_MAX },
];

/** "titleHi" → "Title · हिंदी", "desktopImage" → "Desktop image", "window" → "Starts / ends". */
export function slideFieldLabel(field: string, t: T): string {
  const whole: Record<string, string> = { subtitle: t.subtitleBoth, desktopImage: t.desktopImage, desktopAlt: t.desktopAlt, window: t.window };
  if (whole[field]) return whole[field];
  const lang = field.endsWith("Hi") ? t.hindi : t.english;
  const name = { title: t.titleLabel, cta: t.cta, tokens: t.tokens, placeholders: t.placeholders }[field.slice(0, -2)] ?? field;
  return `${name} · ${lang}`;
}

export function HeroSlideManager({
  slides,
  media,
  values,
  tokens,
  canPublish,
  locale,
  t,
  te,
}: {
  slides: AdminSlideView[];
  media: SlideImageOption[];
  values: Record<Locale, TokenValues>;
  tokens: { name: string; label: string }[];
  canPublish: boolean;
  locale: Locale;
  t: T;
  te: Errors;
}) {
  const [editing, setEditing] = useState<string | null>(null); // "new" or an id
  const [draft, setDraft] = useState<Draft>(empty);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [order, setOrder] = useState(slides);
  const [seen, setSeen] = useState(slides);
  const [pending, startTransition] = useTransition();
  // A refresh after a save brings new props: show them.
  if (seen !== slides) {
    setSeen(slides);
    setOrder(slides);
  }

  function act(work: () => Promise<{ ok: true } | { ok: false; code: string; detail?: string }>, done: string, after?: () => void, undo?: () => void) {
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setNotice({ tone: "success", text: done });
          after?.();
          return;
        }
        undo?.();
        if (result.code === "CONTENT_INCOMPLETE" && result.detail) {
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => slideFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        undo?.();
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  function reorder(next: AdminSlideView[]) {
    const before = order;
    setOrder(next);
    act(
      () => reorderHeroSlidesAction(next.map((s) => s.id)),
      t.reordered,
      undefined,
      () => setOrder(before),
    );
  }

  function open(s: AdminSlideView | null) {
    setNotice(null);
    setConfirming(false);
    setEditing(s ? s.id : "new");
    setDraft(
      s
        ? {
            titleEn: s.titleEn,
            titleHi: s.titleHi,
            subtitleEn: s.subtitleEn,
            subtitleHi: s.subtitleHi,
            ctaLabelEn: s.ctaLabelEn,
            ctaLabelHi: s.ctaLabelHi,
            link: s.link ?? "",
            desktopAssetId: s.desktopAssetId ?? "",
            mobileAssetId: s.mobileAssetId ?? "",
            starts: istInputValue(s.startsAt),
            ends: istInputValue(s.endsAt),
            isPublished: s.isPublished,
          }
        : empty,
    );
    setLoaded(s ? s.updatedAt : null);
  }

  const close = () => setEditing(null);
  const cancel = () => {
    setNotice(null);
    close();
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const linkBad = draft.link.trim() !== "" && !isBannerLink(draft.link.trim());
  const imageOf = (id: string) => media.find((m) => m.id === id);
  const when = (s: AdminSlideView) =>
    [s.startsAt ? fmt(t.from, { at: formatDateTimeIST(s.startsAt, locale) }) : null, s.endsAt ? fmt(t.until, { at: formatDateTimeIST(s.endsAt, locale) }) : null].filter(Boolean).join(" · ") ||
    t.noWindow;
  const titleOf = (s: AdminSlideView) => s.titleEn || t.untitled;

  function save() {
    if (linkBad) {
      setNotice({ tone: "error", text: t.linkInvalid });
      return;
    }
    const input = {
      ...(editing !== "new" ? { id: editing } : {}),
      titleEn: draft.titleEn,
      titleHi: draft.titleHi,
      subtitleEn: draft.subtitleEn,
      subtitleHi: draft.subtitleHi,
      ctaLabelEn: draft.ctaLabelEn,
      ctaLabelHi: draft.ctaLabelHi,
      link: draft.link,
      desktopAssetId: draft.desktopAssetId || null,
      mobileAssetId: draft.mobileAssetId || null,
      startsAt: istInputToIso(draft.starts),
      endsAt: istInputToIso(draft.ends),
      isPublished: draft.isPublished,
      loaded,
    };
    act(() => saveHeroSlideAction(input), t.saved, close);
  }

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="slide-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  const thumb = (id: string | null, className = "h-12 w-20") => {
    const image = id ? imageOf(id) : undefined;
    return image ? (
      // eslint-disable-next-line @next/next/no-img-element -- media-library thumbnail
      <img src={`/api/files/${image.id}`} alt={image.altEn} width={image.width} height={image.height} loading="lazy" className={cn("rounded-md border border-border object-cover", className)} />
    ) : (
      <span className={cn("grid place-items-center rounded-md border border-dashed border-border text-xs text-ink-subtle", className)}>{t.noImage}</span>
    );
  };

  const preview = (lang: Locale) => {
    const L = lang === "hi" ? "Hi" : "En";
    const text = (key: TextKey) => bannerText(draft[key], values[lang]);
    return (
      <div lang={lang} className="flex items-center justify-between gap-4 rounded-(--radius-lg) bg-linear-to-br from-navy-900 to-navy-700 dark:to-navy-100 p-4 text-white">
        <div className="min-w-0">
          <p className="text-lg leading-tight font-bold">{text(`title${L}`) || t.previewEmpty}</p>
          {text(`subtitle${L}`) ? <p className="mt-1 text-sm text-[#d6e2f0]">{text(`subtitle${L}`)}</p> : null}
          {text(`ctaLabel${L}`) ? <span className="mt-2 inline-block rounded-md bg-orange-500 px-3 py-1.5 text-sm font-semibold text-on-accent">{text(`ctaLabel${L}`)}</span> : null}
        </div>
        {thumb(draft.desktopAssetId || null, "h-16 w-28 shrink-0")}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">{t.orderHint}</p>
        <Button onClick={() => open(null)} disabled={pending}>
          <Plus aria-hidden="true" />
          {t.newSlide}
        </Button>
      </div>
      {editing ? null : status}
      {order.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-border bg-surface p-5 text-sm text-ink-muted">{t.empty}</p>
      ) : (
        <SortableList
          items={order}
          getId={(s) => s.id}
          label={t.listLabel}
          disabled={pending}
          onReorder={reorder}
          moveUpLabel={(s) => fmt(t.moveUp, { name: titleOf(s) })}
          moveDownLabel={(s) => fmt(t.moveDown, { name: titleOf(s) })}
          renderItem={(s, i) => (
            <div className="flex flex-wrap items-center gap-3" data-testid={`slide-row-${s.id}`}>
              <span className="w-5 text-center text-sm font-bold text-ink-muted tabular-nums">{i + 1}</span>
              {thumb(s.desktopAssetId)}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold">{titleOf(s)}</p>
                <p className="flex flex-wrap gap-1 text-xs">
                  <span className={cn("rounded-full px-2 py-0.5 font-semibold", STATE_CHIP[s.state])}>{t.states[s.state]}</span>
                  {s.hidden ? <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">{t.notShown}</span> : null}
                </p>
                <p className="text-xs text-ink-muted">{when(s)}</p>
              </div>
              <Button variant="outline" size="sm" aria-label={`${t.edit}: ${titleOf(s)}`} disabled={pending} onClick={() => open(s)}>
                <Pencil aria-hidden="true" />
                {t.edit}
              </Button>
            </div>
          )}
        />
      )}

      {editing ? (
        <form
          className="space-y-4 rounded-(--radius-lg) border border-navy-700 bg-surface p-5"
          data-testid="slide-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-lg font-semibold">{editing === "new" ? t.newTitle : t.editTitle}</h2>
          {TEXTS.map(({ base, max }) => (
            <div key={base} className="grid gap-4 md:grid-cols-2">
              {(["en", "hi"] as const).map((lang) => {
                const key = `${base}${lang === "en" ? "En" : "Hi"}` as TextKey;
                const id = `slide-${key}`;
                const name = base === "title" ? t.titleLabel : base === "subtitle" ? t.subtitle : t.cta;
                return (
                  <div key={lang} className="space-y-1 text-sm">
                    <label htmlFor={id} className="block font-semibold">
                      {name} · {lang === "en" ? t.english : t.hindi}
                    </label>
                    <input id={id} lang={lang} value={draft[key]} maxLength={max} onChange={(e) => set(key, e.target.value)} className={fieldClass} />
                    <div className="flex items-center justify-between gap-2">
                      <select
                        aria-label={`${t.insertToken} · ${name} · ${lang === "en" ? t.english : t.hindi}`}
                        value=""
                        onChange={(e) => {
                          if (e.target.value) set(key, `${draft[key]}{{${e.target.value}}}`.slice(0, max));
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
                        {draft[key].length} / {max}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
          <div className="space-y-1 text-sm">
            <label htmlFor="slide-link" className="block font-semibold">
              {t.link}
            </label>
            <input
              id="slide-link"
              value={draft.link}
              placeholder="/services/ac-repair"
              aria-invalid={linkBad || undefined}
              aria-describedby="slide-link-hint"
              onChange={(e) => set("link", e.target.value)}
              className={fieldClass}
            />
            <p id="slide-link-hint" className={cn("text-xs", linkBad ? "text-red-600" : "text-ink-muted")}>
              {linkBad ? t.linkInvalid : t.linkHint}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(["desktopAssetId", "mobileAssetId"] as const).map((key) => {
              const image = draft[key] ? imageOf(draft[key]) : undefined;
              return (
                <div key={key} className="space-y-1 text-sm">
                  <label htmlFor={`slide-${key}`} className="block font-semibold">
                    {key === "desktopAssetId" ? t.desktopImage : t.mobileImage}
                  </label>
                  <select id={`slide-${key}`} value={draft[key]} onChange={(e) => set(key, e.target.value)} className={fieldClass}>
                    <option value="">{key === "desktopAssetId" ? t.chooseImage : t.sameAsDesktop}</option>
                    {media.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} · {m.width}×{m.height}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    {thumb(draft[key] || null)}
                    <p className="text-xs text-ink-muted">
                      {/* The picture's one alt text is the desktop image's: only that one must have it. */}
                      {image?.altEn ? (
                        fmt(t.altIs, { alt: image.altEn })
                      ) : key === "mobileAssetId" ? (
                        t.mobileHint
                      ) : image ? (
                        <span className="text-red-600">{t.noAlt}</span>
                      ) : (
                        t.desktopHint
                      )}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.starts}</span>
              <input type="datetime-local" value={draft.starts} onChange={(e) => set("starts", e.target.value)} className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.ends}</span>
              <input type="datetime-local" value={draft.ends} onChange={(e) => set("ends", e.target.value)} className={fieldClass} />
            </label>
          </div>
          <p className="text-xs text-ink-muted">{t.windowHint}</p>
          <div className="space-y-2" data-testid="slide-previews">
            <p className="text-sm font-semibold">{t.preview}</p>
            {preview("en")}
            {preview("hi")}
          </div>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="slide-live"
              type="checkbox"
              aria-describedby="slide-live-hint"
              checked={draft.isPublished}
              disabled={!canPublish}
              onChange={(e) => set("isPublished", e.target.checked)}
              className="mt-0.5 size-4 accent-navy-700"
            />
            <div>
              <label htmlFor="slide-live" className="font-semibold">
                {t.liveLabel}
              </label>
              <p id="slide-live-hint" className="text-xs text-ink-muted">
                {canPublish ? t.liveHint : t.noPublish}
              </p>
            </div>
          </div>
          {status}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t.saving : t.save}
            </Button>
            <Button type="button" variant="ghost" onClick={cancel}>
              {t.cancel}
            </Button>
            {editing !== "new" ? (
              confirming ? (
                <span className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t.confirmDelete}>
                  <span className="font-semibold text-red-600">{t.confirmDelete}</span>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => act(() => deleteHeroSlideAction(editing), t.deleted, close)}>
                    {t.deleteYes}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                    {t.keep}
                  </Button>
                </span>
              ) : (
                <Button type="button" variant="ghost" className="ms-auto text-red-600" onClick={() => setConfirming(true)}>
                  {t.delete}
                </Button>
              )
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}
