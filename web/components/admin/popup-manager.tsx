"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { CITIES } from "@/lib/catalog/cities";
import { bannerText, isBannerLink, istInputToIso, istInputValue } from "@/lib/cms/banners";
import { audienceHasCities, POPUP_AUDIENCES, POPUP_BODY_MAX, POPUP_CTA_MAX, POPUP_TITLE_MAX, POPUP_TRIGGERS, type PopupAudience, type PopupState, type PopupTrigger } from "@/lib/cms/popups";
import type { TokenValues } from "@/lib/cms/tokens";
import type { MediaOption } from "@/lib/data/cms";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { deletePopupAction, savePopupAction } from "@/lib/actions/admin-promos";
import { errorText } from "@/components/admin/kit/use-runner";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Banners → Popups (AC-T22, 09 §7.12): the list by state with clicks, and one form below
 * it for a new popup or the one being edited, with a preview in both languages. A popup that is
 * not live is a draft; "Live" publishes it (checked on the server: content, one live per audience).
 */

type T = Messages["admin"]["popups"];

export type AdminPopupView = {
  id: string;
  audience: PopupAudience;
  cities: string[];
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  imageAssetId: string | null;
  ctaLabelEn: string;
  ctaLabelHi: string;
  link: string | null;
  trigger: PopupTrigger;
  startsAt: string | null;
  endsAt: string | null;
  isPublished: boolean;
  updatedAt: string;
  state: PopupState;
  clicks: number;
};

type Draft = {
  audience: PopupAudience;
  cities: string[];
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  imageAssetId: string;
  ctaLabelEn: string;
  ctaLabelHi: string;
  link: string;
  trigger: PopupTrigger;
  starts: string; // datetime-local, India time
  ends: string;
  isPublished: boolean;
};
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };
type TextKey = "titleEn" | "titleHi" | "bodyEn" | "bodyHi" | "ctaLabelEn" | "ctaLabelHi";

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const empty: Draft = { audience: "visitors", cities: [], titleEn: "", titleHi: "", bodyEn: "", bodyHi: "", imageAssetId: "", ctaLabelEn: "", ctaLabelHi: "", link: "", trigger: "delay", starts: "", ends: "", isPublished: false };
const STATES: PopupState[] = ["live", "scheduled", "draft", "ended"];
const STATE_CHIP: Record<PopupState, string> = {
  live: "bg-green-50 text-green-700",
  scheduled: "bg-blue-50 text-blue-600",
  draft: "bg-amber-100 text-amber-800",
  ended: "bg-bg text-ink-muted",
};

/** "bodyHi" → "Text · हिंदी", "overlap" → "Another popup is live then". */
export function popupFieldLabel(field: string, t: T): string {
  const whole: Record<string, string> = { window: t.window, overlap: t.overlap, imageAlt: t.imageAlt };
  if (whole[field]) return whole[field];
  const lang = field.endsWith("Hi") ? t.hindi : t.english;
  const name = { title: t.title, body: t.body, cta: t.cta, tokens: t.tokens, placeholders: t.placeholders }[field.slice(0, -2)] ?? field;
  return `${name} · ${lang}`;
}

export function PopupManager({
  popups,
  media,
  values,
  tokens,
  canPublish,
  locale,
  t,
  te,
  toolbar,
}: {
  popups: AdminPopupView[];
  media: MediaOption[];
  values: Record<Locale, TokenValues>;
  tokens: { name: string; label: string }[];
  canPublish: boolean;
  locale: Locale;
  t: T;
  te: Messages["errors"];
  /** Shown left of "New popup" in one row (the Banners · Announcement · Popups tabs). */
  toolbar?: ReactNode;
}) {
  const [editing, setEditing] = useState<string | null>(null); // "new" or an id
  const [draft, setDraft] = useState<Draft>(empty);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  function act(work: () => Promise<{ ok: true } | { ok: false; code: string; detail?: string }>, done: string, after?: () => void) {
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) {
          setNotice({ tone: "success", text: done });
          after?.();
        } else if (result.code === "CONTENT_INCOMPLETE" && result.detail) {
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => popupFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  function open(p: AdminPopupView | null) {
    setNotice(null);
    setConfirming(false);
    setEditing(p ? p.id : "new");
    setDraft(
      p
        ? {
            audience: p.audience,
            cities: p.cities,
            titleEn: p.titleEn,
            titleHi: p.titleHi,
            bodyEn: p.bodyEn,
            bodyHi: p.bodyHi,
            imageAssetId: p.imageAssetId ?? "",
            ctaLabelEn: p.ctaLabelEn,
            ctaLabelHi: p.ctaLabelHi,
            link: p.link ?? "",
            trigger: p.trigger,
            starts: istInputValue(p.startsAt),
            ends: istInputValue(p.endsAt),
            isPublished: p.isPublished,
          }
        : empty,
    );
    setLoaded(p ? p.updatedAt : null);
  }

  const close = () => setEditing(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const toggleCity = (key: string) => set("cities", draft.cities.includes(key) ? draft.cities.filter((c) => c !== key) : CITIES.map((c) => c.key).filter((c) => c === key || draft.cities.includes(c)));
  const linkBad = draft.link.trim() !== "" && !isBannerLink(draft.link.trim());
  const withCities = audienceHasCities(draft.audience);
  const cityNames = (keys: string[]) => (keys.length ? keys.map((k) => CITIES.find((c) => c.key === k)?.[locale] ?? k).join(", ") : t.allCities);
  const when = (p: AdminPopupView) =>
    [p.startsAt ? fmt(t.from, { at: formatDateTimeIST(p.startsAt, locale) }) : null, p.endsAt ? fmt(t.until, { at: formatDateTimeIST(p.endsAt, locale) }) : null].filter(Boolean).join(" · ") || t.noWindow;

  function save() {
    if (linkBad) {
      setNotice({ tone: "error", text: t.linkInvalid });
      return;
    }
    const input = {
      ...(editing !== "new" ? { id: editing } : {}),
      audience: draft.audience,
      cities: withCities ? draft.cities : [],
      titleEn: draft.titleEn,
      titleHi: draft.titleHi,
      bodyEn: draft.bodyEn,
      bodyHi: draft.bodyHi,
      imageAssetId: draft.imageAssetId || null,
      ctaLabelEn: draft.ctaLabelEn,
      ctaLabelHi: draft.ctaLabelHi,
      link: draft.link,
      trigger: draft.trigger,
      startsAt: istInputToIso(draft.starts),
      endsAt: istInputToIso(draft.ends),
      isPublished: draft.isPublished,
      loaded,
    };
    act(() => savePopupAction(input), t.saved, close);
  }

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="popup-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  const textField = (key: TextKey, label: string, max: number, lang: Locale, multiline = false) => {
    const id = `popup-${key}`;
    const Input = multiline ? "textarea" : "input";
    return (
      <div key={key} className="space-y-1 text-sm">
        <label htmlFor={id} className="block font-semibold">
          {label} · {lang === "en" ? t.english : t.hindi}
        </label>
        <Input id={id} lang={lang} value={draft[key]} maxLength={max} {...(multiline ? { rows: 3 } : {})} onChange={(e) => set(key, e.target.value)} className={fieldClass} />
        <div className="flex items-center justify-between gap-2">
          <select
            aria-label={`${t.insertToken} · ${label} · ${lang === "en" ? t.english : t.hindi}`}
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
  };

  const image = media.find((m) => m.id === draft.imageAssetId);
  const preview = (lang: Locale) => {
    const L = lang === "hi" ? "Hi" : "En";
    const title = bannerText(draft[`title${L}`], values[lang]);
    const body = bannerText(draft[`body${L}`], values[lang]);
    const cta = bannerText(draft[`ctaLabel${L}`], values[lang]);
    return (
      <div lang={lang} className="max-w-sm space-y-2 rounded-(--radius-xl) border border-border bg-surface p-4 shadow-sm" data-testid={`popup-preview-${lang}`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- media-library picture, already sized */}
        {image ? <img src={`/api/files/${image.id}`} alt="" width={image.width} height={image.height} className="h-auto max-h-32 w-full rounded-md object-cover" /> : null}
        <p className="text-lg font-bold">{title || t.previewEmpty}</p>
        <p className="text-sm text-ink-muted">{body}</p>
        {cta && draft.link.trim() ? <span className={cn(buttonVariants({ variant: "cta", size: "sm", block: true }))}>{cta}</span> : null}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {toolbar}
        <Button onClick={() => open(null)} disabled={pending} className="ms-auto">
          <Plus aria-hidden="true" />
          {t.newPopup}
        </Button>
      </div>
      {editing ? null : status}
      {popups.length === 0 ? <p className="rounded-(--radius-lg) border border-border bg-surface p-5 text-sm text-ink-muted">{t.empty}</p> : null}
      {STATES.map((state) => {
        const items = popups.filter((p) => p.state === state);
        if (items.length === 0) return null;
        return (
          <section key={state} className="space-y-2" aria-labelledby={`popups-${state}`}>
            <h2 id={`popups-${state}`} className="text-sm font-bold tracking-wide text-ink-muted uppercase">
              {t.states[state]}
            </h2>
            <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
              {items.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid={`popup-row-${p.id}`}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-semibold">{p.titleEn || <span className="text-ink-muted">{t.untitled}</span>}</p>
                    <p className="flex flex-wrap gap-1 text-xs">
                      <span className={cn("rounded-full px-2 py-0.5 font-semibold", STATE_CHIP[p.state])}>{t.states[p.state]}</span>
                      <span className="rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">{t.audiences[p.audience]}</span>
                      {audienceHasCities(p.audience) ? <span className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{cityNames(p.cities)}</span> : null}
                      <span className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{t.triggers[p.trigger]}</span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      {when(p)} · {fmt(t.clicks, { n: p.clicks })}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" aria-label={`${t.edit}: ${p.titleEn || t.untitled}`} disabled={pending} onClick={() => open(p)}>
                    <Pencil aria-hidden="true" />
                    {t.edit}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {editing ? (
        <form
          className="space-y-4 rounded-(--radius-lg) border border-navy-700 bg-surface p-5"
          data-testid="popup-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-lg font-semibold">{editing === "new" ? t.newTitle : t.editTitle}</h2>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-semibold">{t.audience}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {POPUP_AUDIENCES.map((a) => (
                <label key={a} className="flex items-start gap-2 rounded-md border border-border p-2">
                  <input type="radio" name="popup-audience" value={a} checked={draft.audience === a} onChange={() => set("audience", a)} className="mt-0.5 size-4 accent-navy-700" />
                  <span>
                    <span className="block font-semibold">{t.audiences[a]}</span>
                    <span className="block text-xs text-ink-muted">{t.audienceHints[a]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 md:grid-cols-2">
            {textField("titleEn", t.title, POPUP_TITLE_MAX, "en")}
            {textField("titleHi", t.title, POPUP_TITLE_MAX, "hi")}
            {textField("bodyEn", t.body, POPUP_BODY_MAX, "en", true)}
            {textField("bodyHi", t.body, POPUP_BODY_MAX, "hi", true)}
          </div>
          <div className="space-y-1 text-sm">
            <label htmlFor="popup-image" className="block font-semibold">
              {t.image}
            </label>
            <select id="popup-image" value={draft.imageAssetId} aria-describedby="popup-image-hint" onChange={(e) => set("imageAssetId", e.target.value)} className={fieldClass}>
              <option value="">{t.noImage}</option>
              {media.map((m) => (
                <option key={m.id} value={m.id}>
                  {fmt(t.imageOption, { name: m.name, width: m.width, height: m.height })}
                </option>
              ))}
            </select>
            <p id="popup-image-hint" className="text-xs text-ink-muted">
              {t.imageHint}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {textField("ctaLabelEn", t.cta, POPUP_CTA_MAX, "en")}
            {textField("ctaLabelHi", t.cta, POPUP_CTA_MAX, "hi")}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1 text-sm md:col-span-2">
              <label htmlFor="popup-link" className="block font-semibold">
                {t.link}
              </label>
              <input
                id="popup-link"
                value={draft.link}
                placeholder="/services/ac-repair"
                aria-invalid={linkBad || undefined}
                aria-describedby="popup-link-hint"
                onChange={(e) => set("link", e.target.value)}
                className={fieldClass}
              />
              <p id="popup-link-hint" className={cn("text-xs", linkBad ? "text-red-600" : "text-ink-muted")}>
                {linkBad ? t.linkInvalid : t.linkHint}
              </p>
            </div>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.trigger}</span>
              <select value={draft.trigger} onChange={(e) => set("trigger", e.target.value as PopupTrigger)} className={fieldClass}>
                {POPUP_TRIGGERS.map((tr) => (
                  <option key={tr} value={tr}>
                    {t.triggers[tr]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="space-y-1 text-sm" disabled={!withCities} aria-describedby="popup-cities-hint">
            <legend className="font-semibold">{t.cities}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {CITIES.map((c) => (
                <label key={c.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={withCities && draft.cities.includes(c.key)} onChange={() => toggleCity(c.key)} className="size-4 accent-navy-700" />
                  {c[locale]}
                </label>
              ))}
            </div>
            <p id="popup-cities-hint" className="text-xs text-ink-muted">
              {withCities ? t.citiesHint : t.citiesVisitors}
            </p>
          </fieldset>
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
          <p className="text-xs text-ink-muted">{t.rulesHint}</p>
          <div className="space-y-2" data-testid="popup-previews">
            <p className="text-sm font-semibold">{t.preview}</p>
            <div className="grid gap-3 md:grid-cols-2">
              {preview("en")}
              {preview("hi")}
            </div>
          </div>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="popup-live"
              type="checkbox"
              aria-describedby="popup-live-hint"
              checked={draft.isPublished}
              disabled={!canPublish}
              onChange={(e) => set("isPublished", e.target.checked)}
              className="mt-0.5 size-4 accent-navy-700"
            />
            <div>
              <label htmlFor="popup-live" className="font-semibold">
                {t.liveLabel}
              </label>
              <p id="popup-live-hint" className="text-xs text-ink-muted">
                {canPublish ? t.liveHint : t.noPublish}
              </p>
            </div>
          </div>
          {status}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? t.saving : t.save}
            </Button>
            <Button type="button" variant="ghost" onClick={close}>
              {t.cancel}
            </Button>
            {editing !== "new" ? (
              confirming ? (
                <span className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label={t.confirmDelete}>
                  <span className="font-semibold text-red-600">{t.confirmDelete}</span>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => act(() => deletePopupAction(editing), t.deleted, close)}>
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
