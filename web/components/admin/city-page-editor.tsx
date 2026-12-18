"use client";

import { useState, useTransition } from "react";
import { Eye } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { areaLines, CITY_AREAS_MAX, CITY_INTRO_MAX, CITY_INTRO_MIN, cityPagePath, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, type CityPageContent } from "@/lib/cms/city-pages";
import { saveCityPageAction } from "@/lib/actions/admin-city-pages";
import { errorText } from "@/components/admin/kit/use-runner";
import { Notice, PairField } from "@/components/admin/seo-fields";
import { Button } from "@/components/ui/button";

/*
 * Website → SEO & city pages → one city page (P8-T07 + AC-T14, 09 §7.3): the local intro, the
 * areas (one per line, each language), the search texts and Published. Save sends the whole page
 * with the `updatedAt` it loaded; Preview opens the page in Draft Mode.
 */

type T = Messages["admin"]["seoPages"];
type Errors = Messages["errors"];

export type CityPageEditorProps = {
  city: string;
  serviceId: string;
  serviceSlug: string;
  /** The saved row (null = nothing saved yet). */
  initial: (CityPageContent & { isPublished: boolean; updatedAt: string }) | null;
  /** The standard texts, shown as placeholders. */
  defaults: { titleEn: string; titleHi: string; descriptionEn: string; descriptionHi: string };
  canPublish: boolean;
  t: T;
  te: Errors;
};

/** A field code from the publish check as a sentence (`introEn` → "Intro (English): 80–1000 characters"). */
export function cityFieldLabel(field: string, t: T): string {
  // Message keys can't hold a dot: the server's `seo.title` is `seo:title` there.
  const text = (t.fields as Record<string, string>)[field.replace(".", ":")];
  return text ? fmt(text, { min: CITY_INTRO_MIN, max: CITY_INTRO_MAX }) : field;
}

export function CityPageEditor({ city, serviceId, serviceSlug, initial, defaults, canPublish, t, te }: CityPageEditorProps) {
  const [intro, setIntro] = useState({ en: initial?.introEn ?? "", hi: initial?.introHi ?? "" });
  const [areas, setAreas] = useState({ en: (initial?.areas.en ?? []).join("\n"), hi: (initial?.areas.hi ?? []).join("\n") });
  const [seo, setSeo] = useState(initial?.seo ?? { titleEn: "", titleHi: "", descriptionEn: "", descriptionHi: "" });
  const [published, setPublished] = useState(initial?.isPublished ?? false);
  const [loaded, setLoaded] = useState<string | null>(initial?.updatedAt ?? null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string; fields?: string[] } | null>(null);
  const [pending, startTransition] = useTransition();
  // A live page can only be changed by someone who may publish.
  const locked = !canPublish && (initial?.isPublished ?? false);
  const labels = { english: t.english, hindi: t.hindi, counter: t.counter };
  const path = cityPagePath(city, serviceSlug);

  function save() {
    setNotice(null);
    const input = {
      city,
      serviceId,
      introEn: intro.en,
      introHi: intro.hi,
      areas: { en: areaLines(areas.en), hi: areaLines(areas.hi) },
      seo,
      isPublished: published,
      loaded,
    };
    startTransition(async () => {
      try {
        const result = await saveCityPageAction(input);
        if (result.ok) {
          setLoaded(result.value.updatedAt);
          setNotice({ tone: "success", text: t.saved });
        } else if (result.code === "CONTENT_INCOMPLETE" && result.detail) {
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => cityFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset disabled={locked || pending} className="space-y-6">
        <PairField
          label={t.introLabel}
          hint={fmt(t.introHint, { min: CITY_INTRO_MIN, max: CITY_INTRO_MAX })}
          en={intro.en}
          hi={intro.hi}
          onChange={(lang, value) => setIntro((v) => ({ ...v, [lang]: value }))}
          max={CITY_INTRO_MAX}
          rows={6}
          labels={labels}
        />
        <PairField
          label={t.areasLabel}
          hint={fmt(t.areasHint, { max: CITY_AREAS_MAX })}
          en={areas.en}
          hi={areas.hi}
          onChange={(lang, value) => setAreas((v) => ({ ...v, [lang]: value }))}
          rows={5}
          labels={labels}
        />
        <PairField
          label={t.seoTitle}
          hint={t.seoHint}
          en={seo.titleEn}
          hi={seo.titleHi}
          onChange={(lang, value) => setSeo((v) => ({ ...v, [lang === "en" ? "titleEn" : "titleHi"]: value }))}
          max={SEO_TITLE_MAX}
          labels={labels}
          placeholder={{ en: defaults.titleEn, hi: defaults.titleHi }}
        />
        <PairField
          label={t.seoDescription}
          hint={t.seoHint}
          en={seo.descriptionEn}
          hi={seo.descriptionHi}
          onChange={(lang, value) => setSeo((v) => ({ ...v, [lang === "en" ? "descriptionEn" : "descriptionHi"]: value }))}
          max={SEO_DESCRIPTION_MAX}
          rows={2}
          labels={labels}
          placeholder={{ en: defaults.descriptionEn, hi: defaults.descriptionHi }}
        />
        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={published} disabled={!canPublish} onChange={(e) => setPublished(e.target.checked)} className="size-5 accent-navy-700" />
            {t.publishedLabel}
          </label>
          {!canPublish ? <p className="text-xs text-ink-muted">{t.publishHint}</p> : null}
        </div>
      </fieldset>

      <Notice notice={notice} testId="city-page-problems" />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={locked || pending}>
          {t.save}
        </Button>
        {(["en", "hi"] as const).map((lang) => (
          <a
            key={lang}
            href={`/api/cms/preview?path=/${lang}${path}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-border px-3 text-sm font-semibold text-navy-700 hover:border-navy-700"
          >
            <Eye aria-hidden="true" className="size-4" />
            {lang === "en" ? t.preview : t.previewHi}
          </a>
        ))}
      </div>
    </form>
  );
}
