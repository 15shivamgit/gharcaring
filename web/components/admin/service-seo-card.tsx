"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { Messages } from "@/lib/i18n/messages";
import { SEO_DESCRIPTION_MAX, SEO_TITLE_MAX } from "@/lib/cms/city-pages";
import { SERVICE_SEO_BLOCK, servicePage, type ServiceSeo } from "@/lib/cms/service-seo";
import type { MediaOption } from "@/lib/data/cms";
import { publishBlocksAction, saveBlockDraftAction } from "@/lib/actions/admin-cms";
import { errorText } from "@/components/admin/kit/use-runner";
import { cityFieldLabel } from "@/components/admin/city-page-editor";
import { fieldClass, Notice, PairField } from "@/components/admin/seo-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils/cn";

/*
 * Website → SEO & city pages → one service page (P8-T07 + AC-T14, 09 §7.3): search title,
 * description and share image, kept as the `seo` block of `service:<slug>` (draft → publish).
 */

type T = Messages["admin"]["seoPages"];
type Errors = Messages["errors"];
export type SeoState = "default" | "draft" | "published";

export type ServiceSeoCardProps = {
  slug: string;
  name: string;
  /** The service's own texts, shown as placeholders. */
  defaults: { titleEn: string; titleHi: string; descriptionEn: string; descriptionHi: string };
  initial: ServiceSeo;
  loaded: string | null;
  state: SeoState;
  media: MediaOption[];
  libraryHref: string;
  canPublish: boolean;
  t: T;
  te: Errors;
};

const STATE_CLASS: Record<SeoState, string> = {
  default: "bg-navy-50 text-ink-muted",
  draft: "bg-orange-50 text-orange-700",
  published: "bg-green-50 text-green-700",
};

export function ServiceSeoCard({ slug, name, defaults, initial, loaded: firstLoaded, state: firstState, media, libraryHref, canPublish, t, te }: ServiceSeoCardProps) {
  const [seo, setSeo] = useState<ServiceSeo>(initial);
  const [loaded, setLoaded] = useState(firstLoaded);
  const [state, setState] = useState<SeoState>(firstState);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string; fields?: string[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const labels = { english: t.english, hindi: t.hindi, counter: t.counter };
  const page = servicePage(slug);
  const set = (key: keyof ServiceSeo) => (value: string) => setSeo((v) => ({ ...v, [key]: value }));

  function fail(code: string, detail?: string) {
    if (code === "CONTENT_INCOMPLETE" && detail) setNotice({ tone: "error", text: t.incomplete, fields: detail.split(",").map((f) => cityFieldLabel(f, t)) });
    else setNotice({ tone: "error", text: errorText(code, te) });
  }

  /** Saves the draft; then, with `publish`, publishes the page. */
  function run(publish: boolean) {
    setNotice(null);
    startTransition(async () => {
      try {
        const saved = await saveBlockDraftAction({ page, type: SERVICE_SEO_BLOCK, content: { sort: 0, visible: true, data: seo }, loaded });
        if (!saved.ok) return fail(saved.code, "detail" in saved ? saved.detail : undefined);
        setLoaded(saved.value.updatedAt);
        setState("draft");
        if (!publish) return setNotice({ tone: "success", text: t.saved });
        const published = await publishBlocksAction(page);
        if (!published.ok) return fail(published.code, "detail" in published ? published.detail : undefined);
        setState("published");
        setNotice({ tone: "success", text: published.value ? t.publishedDone : t.noChanges });
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  return (
    <Card className="space-y-4" data-testid={`service-seo-${slug}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{name}</h3>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", STATE_CLASS[state])}>{t.state[state]}</span>
      </div>
      <fieldset disabled={pending} className="space-y-4">
        <PairField
          label={t.seoTitle}
          hint={t.seoHint}
          en={seo.titleEn}
          hi={seo.titleHi}
          onChange={(lang, value) => set(lang === "en" ? "titleEn" : "titleHi")(value)}
          max={SEO_TITLE_MAX}
          labels={labels}
          placeholder={{ en: defaults.titleEn, hi: defaults.titleHi }}
        />
        <PairField
          label={t.seoDescription}
          hint={t.seoHint}
          en={seo.descriptionEn}
          hi={seo.descriptionHi}
          onChange={(lang, value) => set(lang === "en" ? "descriptionEn" : "descriptionHi")(value)}
          max={SEO_DESCRIPTION_MAX}
          rows={2}
          labels={labels}
          placeholder={{ en: defaults.descriptionEn, hi: defaults.descriptionHi }}
        />
        <div className="space-y-1 text-sm">
          <label htmlFor={`seo-image-${slug}`} className="block font-semibold">
            {t.shareImage}
          </label>
          <select id={`seo-image-${slug}`} value={seo.imageId} onChange={(e) => set("imageId")(e.target.value)} className={fieldClass}>
            <option value="">{t.noImage}</option>
            {media.map((m) => (
              <option key={m.id} value={m.id}>
                {`${m.name} · ${m.width}×${m.height}`}
              </option>
            ))}
          </select>
          <Link href={libraryHref} className="text-xs font-medium text-navy-700 hover:underline">
            {t.libraryLink}
          </Link>
        </div>
      </fieldset>
      <Notice notice={notice} testId={`service-seo-problems-${slug}`} />
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" onClick={() => run(false)} disabled={pending}>
          {t.saveDraft}
        </Button>
        {canPublish ? (
          <Button onClick={() => run(true)} disabled={pending}>
            {t.publish}
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
