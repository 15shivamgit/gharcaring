"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { CITIES } from "@/lib/catalog/cities";
import {
  BANNER_MESSAGE_MAX,
  BANNER_PLACES,
  BANNER_PRIORITY_MAX,
  BANNER_PRIORITY_MIN,
  BANNER_STYLES,
  bannerHref,
  bannerText,
  isBannerLink,
  istInputToIso,
  istInputValue,
  placeHasCities,
  type BannerPlace,
  type BannerState,
  type BannerStyle,
} from "@/lib/cms/banners";
import type { TokenValues } from "@/lib/cms/tokens";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { deleteBannerAction, saveBannerAction } from "@/lib/actions/admin-banners";
import { errorText } from "@/components/admin/kit/use-runner";
import { BannerBox } from "@/components/shared/banner-strip";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Banners (AC-T13, 09 §7.3 "How AC-T13 builds it", §7.5): the list by state, and one form
 * below it for a new banner or the one being edited, with a preview in both languages. A banner
 * that is not live is a draft; "Live on the website" publishes it (checked on the server first).
 */

type T = Messages["admin"]["banners"];
type Errors = Messages["errors"];

export type AdminBannerView = {
  id: string;
  placement: BannerPlace;
  messageEn: string;
  messageHi: string;
  link: string | null;
  style: BannerStyle;
  cities: string[];
  startsAt: string | null;
  endsAt: string | null;
  priority: number;
  isPublished: boolean;
  updatedAt: string;
  state: BannerState;
  clicks: number;
};

type Draft = {
  placement: BannerPlace;
  messageEn: string;
  messageHi: string;
  link: string;
  style: BannerStyle;
  cities: string[];
  starts: string; // datetime-local, India time
  ends: string;
  priority: number;
  isPublished: boolean;
};
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const empty: Draft = { placement: "app_home", messageEn: "", messageHi: "", link: "", style: "info", cities: [], starts: "", ends: "", priority: 5, isPublished: false };
const STATES: BannerState[] = ["live", "scheduled", "draft", "ended"];
const STATE_CHIP: Record<BannerState, string> = {
  live: "bg-green-50 text-green-700",
  scheduled: "bg-blue-50 text-blue-600",
  draft: "bg-amber-100 text-amber-800",
  ended: "bg-bg text-ink-muted",
};

/** "messageHi" → "Message · हिंदी", "window" → "Starts / ends". */
export function bannerFieldLabel(field: string, t: T): string {
  if (field === "window") return t.window;
  const lang = field.endsWith("Hi") ? t.hindi : t.english;
  const name = { message: t.message, tokens: t.tokens, placeholders: t.placeholders }[field.slice(0, -2)] ?? field;
  return `${name} · ${lang}`;
}

export function BannerManager({
  banners,
  values,
  tokens,
  canPublish,
  locale,
  t,
  tb,
  te,
  toolbar,
}: {
  banners: AdminBannerView[];
  values: Record<Locale, TokenValues>;
  /** Insert token: name → label in the admin's language. */
  tokens: { name: string; label: string }[];
  canPublish: boolean;
  locale: Locale;
  t: T;
  tb: Messages["banners"];
  te: Errors;
  /** Shown left of "New banner" in one row (the Banners · Announcement · Popups tabs). */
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
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => bannerFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  function open(b: AdminBannerView | null) {
    setNotice(null);
    setConfirming(false);
    setEditing(b ? b.id : "new");
    setDraft(
      b
        ? {
            placement: b.placement,
            messageEn: b.messageEn,
            messageHi: b.messageHi,
            link: b.link ?? "",
            style: b.style,
            cities: b.cities,
            starts: istInputValue(b.startsAt),
            ends: istInputValue(b.endsAt),
            priority: b.priority,
            isPublished: b.isPublished,
          }
        : empty,
    );
    setLoaded(b ? b.updatedAt : null);
  }

  const close = () => setEditing(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const toggleCity = (key: string) => set("cities", draft.cities.includes(key) ? draft.cities.filter((c) => c !== key) : CITIES.map((c) => c.key).filter((c) => c === key || draft.cities.includes(c)));
  const linkBad = draft.link.trim() !== "" && !isBannerLink(draft.link.trim());
  const cityNames = (keys: string[]) => (keys.length ? keys.map((k) => CITIES.find((c) => c.key === k)?.[locale] ?? k).join(", ") : t.allCities);
  const when = (b: AdminBannerView) =>
    [b.startsAt ? fmt(t.from, { at: formatDateTimeIST(b.startsAt, locale) }) : null, b.endsAt ? fmt(t.until, { at: formatDateTimeIST(b.endsAt, locale) }) : null].filter(Boolean).join(" · ") ||
    t.noWindow;

  function save() {
    if (linkBad) {
      setNotice({ tone: "error", text: t.linkInvalid });
      return;
    }
    const input = {
      ...(editing !== "new" ? { id: editing } : {}),
      placement: draft.placement,
      messageEn: draft.messageEn,
      messageHi: draft.messageHi,
      link: draft.link,
      style: draft.style,
      cities: placeHasCities(draft.placement) ? draft.cities : [],
      startsAt: istInputToIso(draft.starts),
      endsAt: istInputToIso(draft.ends),
      priority: draft.priority,
      isPublished: draft.isPublished,
      loaded,
    };
    act(() => saveBannerAction(input), t.saved, close);
  }

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="banner-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  const preview = (lang: Locale) => {
    const message = bannerText(lang === "hi" ? draft.messageHi : draft.messageEn, values[lang]);
    const link = isBannerLink(draft.link.trim()) ? bannerHref(draft.link.trim(), lang) : null;
    return (
      <BannerBox
        banner={{ id: "preview", key: "preview", placement: draft.placement, style: draft.style, message: message || t.previewEmpty, href: link?.href ?? null, external: link?.external ?? false, cities: [] }}
        variant={draft.placement === "site_top" ? "strip" : "card"}
        lang={lang}
        t={tb}
        preview
      />
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {toolbar}
        <Button onClick={() => open(null)} disabled={pending} className="ms-auto">
          <Plus aria-hidden="true" />
          {t.newBanner}
        </Button>
      </div>
      {editing ? null : status}
      {banners.length === 0 ? <p className="rounded-(--radius-lg) border border-border bg-surface p-5 text-sm text-ink-muted">{t.empty}</p> : null}
      {STATES.map((state) => {
        const items = banners.filter((b) => b.state === state);
        if (items.length === 0) return null;
        return (
          <section key={state} className="space-y-2" aria-labelledby={`banners-${state}`}>
            <h2 id={`banners-${state}`} className="text-sm font-bold tracking-wide text-ink-muted uppercase">
              {t.states[state]}
            </h2>
            <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
              {items.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid={`banner-row-${b.id}`}>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-semibold">{b.messageEn || <span className="text-ink-muted">{t.untitled}</span>}</p>
                    <p className="flex flex-wrap gap-1 text-xs">
                      <span className={cn("rounded-full px-2 py-0.5 font-semibold", STATE_CHIP[b.state])}>{t.states[b.state]}</span>
                      <span className="rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">{t.places[b.placement]}</span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{cityNames(b.cities)}</span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{fmt(t.priorityChip, { n: b.priority })}</span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      {when(b)} · {fmt(t.clicks, { n: b.clicks })}
                    </p>
                  </div>
                  <Button variant="outline" size="sm" aria-label={`${t.edit}: ${b.messageEn || t.untitled}`} disabled={pending} onClick={() => open(b)}>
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
          data-testid="banner-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-lg font-semibold">{editing === "new" ? t.newTitle : t.editTitle}</h2>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-semibold">{t.placement}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {BANNER_PLACES.map((p) => (
                <label key={p} className="flex items-start gap-2 rounded-md border border-border p-2">
                  <input type="radio" name="banner-placement" value={p} checked={draft.placement === p} onChange={() => set("placement", p)} className="mt-0.5 size-4 accent-navy-700" />
                  <span>
                    <span className="block font-semibold">{t.places[p]}</span>
                    <span className="block text-xs text-ink-muted">{t.placeHints[p]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 md:grid-cols-2">
            {(["en", "hi"] as const).map((lang) => {
              const key = lang === "en" ? "messageEn" : "messageHi";
              const id = `banner-${key}`;
              return (
                <div key={lang} className="space-y-1 text-sm">
                  <label htmlFor={id} className="block font-semibold">
                    {t.message} · {lang === "en" ? t.english : t.hindi}
                  </label>
                  <input id={id} lang={lang} value={draft[key]} maxLength={BANNER_MESSAGE_MAX} onChange={(e) => set(key, e.target.value)} className={fieldClass} />
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label={`${t.insertToken} · ${lang === "en" ? t.english : t.hindi}`}
                      value=""
                      onChange={(e) => {
                        if (e.target.value) set(key, `${draft[key]}{{${e.target.value}}}`.slice(0, BANNER_MESSAGE_MAX));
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
                      {draft[key].length} / {BANNER_MESSAGE_MAX}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1 text-sm md:col-span-2">
              <label htmlFor="banner-link" className="block font-semibold">
                {t.link}
              </label>
              <input
                id="banner-link"
                value={draft.link}
                placeholder="/services/geyser-repair"
                aria-invalid={linkBad || undefined}
                aria-describedby="banner-link-hint"
                onChange={(e) => set("link", e.target.value)}
                className={fieldClass}
              />
              <p id="banner-link-hint" className={cn("text-xs", linkBad ? "text-red-600" : "text-ink-muted")}>
                {linkBad ? t.linkInvalid : t.linkHint}
              </p>
            </div>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.style}</span>
              <select value={draft.style} onChange={(e) => set("style", e.target.value as BannerStyle)} className={fieldClass}>
                {BANNER_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {t.styles[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="space-y-1 text-sm" disabled={!placeHasCities(draft.placement)} aria-describedby="banner-cities-hint">
            <legend className="font-semibold">{t.cities}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {CITIES.map((c) => (
                <label key={c.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={placeHasCities(draft.placement) && draft.cities.includes(c.key)} onChange={() => toggleCity(c.key)} className="size-4 accent-navy-700" />
                  {c[locale]}
                </label>
              ))}
            </div>
            <p id="banner-cities-hint" className="text-xs text-ink-muted">
              {placeHasCities(draft.placement) ? t.citiesHint : t.citiesSiteTop}
            </p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.starts}</span>
              <input type="datetime-local" value={draft.starts} onChange={(e) => set("starts", e.target.value)} className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.ends}</span>
              <input type="datetime-local" value={draft.ends} onChange={(e) => set("ends", e.target.value)} className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.priority}</span>
              <select value={draft.priority} onChange={(e) => set("priority", Number(e.target.value))} className={fieldClass}>
                {Array.from({ length: BANNER_PRIORITY_MAX - BANNER_PRIORITY_MIN + 1 }, (_, i) => BANNER_PRIORITY_MAX - i).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-xs text-ink-muted">{t.windowHint}</p>
          <div className="space-y-2" data-testid="banner-previews">
            <p className="text-sm font-semibold">{t.preview}</p>
            {preview("en")}
            {preview("hi")}
          </div>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="banner-live"
              type="checkbox"
              aria-describedby="banner-live-hint"
              checked={draft.isPublished}
              disabled={!canPublish}
              onChange={(e) => set("isPublished", e.target.checked)}
              className="mt-0.5 size-4 accent-navy-700"
            />
            <div>
              <label htmlFor="banner-live" className="font-semibold">
                {t.liveLabel}
              </label>
              <p id="banner-live-hint" className="text-xs text-ink-muted">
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
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => act(() => deleteBannerAction(editing), t.deleted, close)}>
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
