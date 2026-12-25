"use client";

import { useState, useTransition, type CSSProperties } from "react";
import Link from "next/link";
import { Tag } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { MediaOption } from "@/lib/data/cms";
import { ACCENT_KEYS, BASE_ACCENT, FESTIVE_ACCENTS, LIGHT_NEUTRALS, PRESET_KEYS, THEME_PRESETS, type FestiveAccent, type Theme, type ThemePreset } from "@/lib/brand/theme";
import { drawAppIcon } from "@/lib/brand/draw-icon";
import { istInputToIso, istInputValue } from "@/lib/cms/banners";
import { saveThemeAction } from "@/lib/actions/admin-theme";
import { errorText } from "@/components/admin/kit/use-runner";
import { Logo } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Theme (AC-T20, 09 §7.9 "How AC-T20 builds it"): colour preset, festive accent with its
 * dates, logo and app icon from the media library, and a preview that follows the choices. Saving
 * makes it live (`cms.publish`); a newly chosen app icon is first drawn into a 512 × 512 PNG here.
 */

type T = Messages["admin"]["theme"];
type Errors = Messages["errors"];
type Notice = { tone: "success" | "error"; text: string };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 aria-invalid:border-red-600";
const media = (id: string) => `/api/files/${id}`;

/** The site's look with these choices: its own CSS variables, so only this box changes. */
export function ThemePreview({ preset, accent, logoSrc, t }: { preset: ThemePreset; accent: FestiveAccent | null; logoSrc: string | null; t: T["sample"] }) {
  // Every variable, also today's ones: the page around keeps the live theme. Always the light
  // site, also while the console is in dark mode.
  const vars: Record<string, string> = { colorScheme: "light" };
  for (const [token, value] of Object.entries(LIGHT_NEUTRALS)) vars[`--color-${token}`] = value;
  for (const [token, value] of Object.entries(THEME_PRESETS[preset])) vars[`--color-${token}`] = value;
  for (const [token, value] of Object.entries(accent ? FESTIVE_ACCENTS[accent] : BASE_ACCENT)) vars[`--color-${token}`] = value;
  return (
    <div style={vars as CSSProperties} inert className="space-y-3 rounded-(--radius-lg) border border-border bg-bg p-3" data-testid="theme-preview" data-preset={preset} data-accent={accent ?? ""}>
      <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2">
        <Logo markSrc={logoSrc} />
        <span className="text-sm font-semibold text-navy-700">{t.link}</span>
      </div>
      <div className="rounded-(--radius-lg) bg-linear-to-br from-navy-900 to-navy-700 p-4 text-white">
        <p className="text-xs font-extrabold tracking-[0.14em] text-orange-500 uppercase">{t.eyebrow}</p>
        <p className="mt-1 text-xl font-bold">{t.heading}</p>
        <Button variant="cta" size="sm" className="mt-3" tabIndex={-1}>
          {t.book}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" tabIndex={-1}>
          {t.primary}
        </Button>
        <Button size="sm" variant="outline" tabIndex={-1}>
          {t.outline}
        </Button>
        <span className="rounded-full bg-orange-500 px-1.5 py-0.5 text-[0.65rem] leading-none font-bold text-on-accent uppercase">{t.badge}</span>
      </div>
      <p className="flex items-center gap-2 rounded-md bg-orange-50 px-3 py-2 text-sm text-ink">
        <Tag aria-hidden="true" className="size-4 shrink-0 text-orange-700" />
        {t.offer}
      </p>
      <p className="rounded-md bg-navy-50 px-3 py-2 text-sm text-ink">{t.info}</p>
      <div className="rounded-md bg-navy-900 px-3 py-2 text-sm">
        <p className="font-semibold text-[#ffb45c]">{t.footerTitle}</p>
        <p className="text-[#dbe6f2]">{t.footerLink}</p>
      </div>
    </div>
  );
}

export function ThemeForm({ theme, loaded: initialLoaded, media: options, canSave, settingsHref, t, te }: { theme: Theme; loaded: string | null; media: MediaOption[]; canSave: boolean; settingsHref: string; t: T; te: Errors }) {
  const [preset, setPreset] = useState<ThemePreset>(theme.preset);
  const [accent, setAccent] = useState<FestiveAccent | "">(theme.festive?.accent ?? "");
  const [starts, setStarts] = useState(istInputValue(theme.festive?.startsAt ?? null));
  const [ends, setEnds] = useState(istInputValue(theme.festive?.endsAt ?? null));
  const [logoId, setLogoId] = useState(theme.logoId);
  const [iconId, setIconId] = useState(theme.appIcon?.sourceId ?? "");
  const [loaded, setLoaded] = useState(initialLoaded);
  const [saved, setSaved] = useState(theme.appIcon);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();

  const endsMissing = accent !== "" && !ends;
  const badWindow = accent !== "" && Boolean(starts && ends) && starts >= ends;
  const picture = (m: MediaOption) => `${m.name} · ${m.width} × ${m.height}`;

  function save() {
    setNotice(null);
    startTransition(async () => {
      try {
        const data = new FormData();
        let appIcon: { sourceId: string; background: string } | null = null;
        if (iconId && iconId === saved?.sourceId) appIcon = { sourceId: iconId, background: saved.background };
        else if (iconId) {
          let drawn: Awaited<ReturnType<typeof drawAppIcon>>;
          try {
            drawn = await drawAppIcon(media(iconId));
          } catch {
            setNotice({ tone: "error", text: t.iconFailed });
            return;
          }
          appIcon = { sourceId: iconId, background: drawn.background };
          data.set("icon", drawn.png, "app-icon.png");
        }
        const festive = accent ? { accent, startsAt: istInputToIso(starts), endsAt: istInputToIso(ends) } : null;
        data.set("input", JSON.stringify({ preset, logoId, appIcon, festive, loaded }));
        const result = await saveThemeAction(data);
        if (!result.ok) {
          setNotice({ tone: "error", text: errorText(result.code, te) });
          return;
        }
        setLoaded(result.value.updatedAt);
        if (appIcon && appIcon.sourceId !== saved?.sourceId) setSaved({ sourceId: appIcon.sourceId, fileId: "", background: appIcon.background });
        if (!appIcon) setSaved(null);
        setNotice({ tone: "success", text: result.value.changed ? t.saved : t.nothingChanged });
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-5">
        <fieldset className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-5">
          <legend className="px-1 text-lg font-semibold">{t.colours}</legend>
          <p className="text-sm text-ink-muted">{t.coloursHint}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {PRESET_KEYS.map((key) => {
              const p = THEME_PRESETS[key];
              return (
                <label key={key} className={cn("flex cursor-pointer flex-col gap-2 rounded-(--radius-lg) border-2 p-3 text-sm", preset === key ? "border-navy-700 bg-navy-50" : "border-border hover:bg-navy-50")}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name="preset" value={key} checked={preset === key} onChange={() => setPreset(key)} className="size-4 accent-navy-700" />
                    <span className="font-semibold">{t.presets[key]}</span>
                  </span>
                  <span aria-hidden="true" className="flex gap-1">
                    {[p["navy-900"], p["navy-700"], p["navy-100"], p["navy-50"], BASE_ACCENT["orange-500"]].map((c) => (
                      <span key={c} className="size-6 rounded-full border border-border" style={{ background: c }} />
                    ))}
                  </span>
                  {theme.preset === key ? <span className="text-xs font-semibold text-green-700">{t.inUse}</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-5">
          <legend className="px-1 text-lg font-semibold">{t.festive}</legend>
          <p className="text-sm text-ink-muted">{t.festiveHint}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3">
            <label className="space-y-1 text-sm lg:col-span-1 xl:col-span-2 2xl:col-span-1">
              <span className="block font-semibold">{t.accent}</span>
              <select value={accent} onChange={(e) => setAccent(e.target.value as FestiveAccent | "")} className={fieldClass}>
                <option value="">{t.accentNone}</option>
                {ACCENT_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {t.accents[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.starts}</span>
              <input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} disabled={!accent} className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="block font-semibold">{t.ends}</span>
              <input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} disabled={!accent} aria-invalid={endsMissing || badWindow || undefined} className={fieldClass} />
            </label>
          </div>
          {endsMissing ? <p className="text-sm text-red-600">{t.endsRequired}</p> : null}
          {badWindow ? <p className="text-sm text-red-600">{t.window}</p> : null}
        </fieldset>

        <fieldset className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-5">
          <legend className="px-1 text-lg font-semibold">{t.pictures}</legend>
          {options.length === 0 ? <p className="text-sm text-ink-muted">{t.noMedia}</p> : null}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 text-sm">
              <label className="block space-y-1">
                <span className="block font-semibold">{t.logo}</span>
                <select value={logoId} onChange={(e) => setLogoId(e.target.value)} aria-describedby="theme-logo-hint" className={fieldClass}>
                  <option value="">{t.logoNone}</option>
                  {options.map((m) => (
                    <option key={m.id} value={m.id}>
                      {picture(m)}
                    </option>
                  ))}
                </select>
              </label>
              <p id="theme-logo-hint" className="text-xs text-ink-muted">
                {t.logoHint}
              </p>
            </div>
            <div className="space-y-2 text-sm">
              <label className="block space-y-1">
                <span className="block font-semibold">{t.appIcon}</span>
                <select value={iconId} onChange={(e) => setIconId(e.target.value)} aria-describedby="theme-icon-hint" className={fieldClass}>
                  <option value="">{t.appIconNone}</option>
                  {options.map((m) => (
                    <option key={m.id} value={m.id}>
                      {picture(m)}
                    </option>
                  ))}
                </select>
              </label>
              <p id="theme-icon-hint" className="text-xs text-ink-muted">
                {t.appIconHint}
              </p>
              {iconId ? (
                <div className="flex items-center gap-3" data-testid="icon-preview">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small preview of a media picture */}
                  <img src={media(iconId)} alt="" width={48} height={48} className="size-12 rounded-md border border-border object-contain" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={media(iconId)} alt="" width={48} height={48} className="size-12 rounded-full border border-border object-contain p-1" />
                  <span className="text-xs text-ink-muted">{t.iconShapes}</span>
                </div>
              ) : null}
            </div>
          </div>
          <p className="text-sm text-ink-muted">
            {t.shareImage}{" "}
            <Link href={settingsHref} className="font-semibold text-navy-700 underline">
              {t.shareImageLink}
            </Link>
          </p>
        </fieldset>

        {notice ? (
          <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm font-semibold", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
            {notice.text}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="cta" onClick={save} disabled={pending || !canSave || endsMissing || badWindow}>
            {pending ? t.saving : t.save}
          </Button>
          {canSave ? null : <p className="text-xs text-ink-muted">{t.readOnly}</p>}
        </div>
      </div>

      <aside className="space-y-2 lg:sticky lg:top-20 lg:self-start" aria-labelledby="theme-preview-title">
        <h2 id="theme-preview-title" className="font-semibold">
          {t.preview}
        </h2>
        <p className="text-xs text-ink-muted">{t.previewHint}</p>
        <ThemePreview preset={preset} accent={accent || null} logoSrc={logoId ? media(logoId) : null} t={t.sample} />
      </aside>
    </div>
  );
}
