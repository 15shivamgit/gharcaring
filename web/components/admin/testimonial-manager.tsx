"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { CITIES } from "@/lib/catalog/cities";
import { TESTIMONIAL_NAME_MAX, TESTIMONIAL_TEXT_MAX } from "@/lib/cms/testimonials";
import type { MediaOption } from "@/lib/data/cms";
import { deleteTestimonialAction, moveTestimonialAction, saveTestimonialAction } from "@/lib/actions/admin-cms-lists";
import { errorText } from "@/components/admin/kit/use-runner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → Testimonials (AC-T12, 09 §7.3 "How AC-T12 builds it"): the list in home-page order,
 * Move up / down, and one form for a new testimonial or the one being edited. "From a review"
 * fills the rating and the English text from a real 4–5★ review (no customer details shown);
 * publishing needs the customer's consent.
 */

type T = Messages["admin"]["testimonials"];
type Errors = Messages["errors"];
type Locale = "en" | "hi";

export type AdminTestimonialView = {
  id: string;
  name: string;
  city: string | null;
  textEn: string;
  textHi: string;
  rating: number;
  photoAssetId: string | null;
  reviewId: string | null;
  consent: boolean;
  isPublished: boolean;
  updatedAt: string;
};
export type ReviewOption = { id: string; rating: number; comment: string; service: string; city: string | null; when: string };
type Draft = Omit<AdminTestimonialView, "id" | "updatedAt">;
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";
const empty: Draft = { name: "", city: null, textEn: "", textHi: "", rating: 5, photoAssetId: null, reviewId: null, consent: false, isPublished: false };
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function testimonialFieldLabel(field: string, t: T): string {
  return { name: t.name, textEn: `${t.text} · ${t.english}`, textHi: `${t.text} · ${t.hindi}`, consent: t.consentShort }[field] ?? field;
}

export function TestimonialManager({
  items,
  reviews,
  media,
  libraryHref,
  canPublish,
  locale,
  t,
  te,
}: {
  items: AdminTestimonialView[];
  reviews: ReviewOption[];
  media: MediaOption[];
  libraryHref: string;
  canPublish: boolean;
  locale: Locale;
  t: T;
  te: Errors;
}) {
  const [editing, setEditing] = useState<string | null>(null);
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
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => testimonialFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  function open(item: AdminTestimonialView | null) {
    setNotice(null);
    setConfirming(false);
    setEditing(item ? item.id : "new");
    setDraft(item ? { ...item } : empty);
    setLoaded(item ? item.updatedAt : null);
  }

  const close = () => setEditing(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const cityName = (key: string | null) => CITIES.find((c) => c.key === key)?.[locale] ?? null;
  const linked = reviews.find((r) => r.id === draft.reviewId);
  const photo = media.find((m) => m.id === draft.photoAssetId);

  function pickReview(id: string) {
    const review = reviews.find((r) => r.id === id);
    setDraft((d) =>
      review ? { ...d, reviewId: review.id, rating: review.rating, textEn: d.textEn.trim() ? d.textEn : review.comment.slice(0, TESTIMONIAL_TEXT_MAX), city: d.city ?? review.city } : { ...d, reviewId: null },
    );
  }

  function save() {
    const { name, city, textEn, textHi, rating, photoAssetId, reviewId, consent, isPublished } = draft;
    const input = { name, city, textEn, textHi, rating, photoAssetId, reviewId, consent, isPublished, ...(editing !== "new" ? { id: editing } : {}), loaded };
    act(() => saveTestimonialAction(input), t.saved, close);
  }

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="testimonial-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {items.length ? <p className="text-sm text-ink-muted">{t.orderHint}</p> : null}
        <Button onClick={() => open(null)} disabled={pending} className="ms-auto">
          <Plus aria-hidden="true" />
          {t.newTestimonial}
        </Button>
      </div>
      {editing ? null : status}
      {items.length ? (
        <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
          {items.map((item, i) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid={`testimonial-row-${item.id}`}>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold">
                  {item.name || <span className="text-ink-muted">{t.untitled}</span>}
                  {cityName(item.city) ? <span className="font-normal text-ink-muted"> · {cityName(item.city)}</span> : null}
                  <span className="ms-2 text-orange-700" role="img" aria-label={fmt(t.ratingLabel, { n: item.rating })}>
                    {stars(item.rating)}
                  </span>
                </p>
                <p className="line-clamp-2 text-sm text-ink-muted">{item.textEn}</p>
                <p className="flex flex-wrap gap-1 text-xs">
                  <span className={cn("rounded-full px-2 py-0.5 font-semibold", item.isPublished ? "bg-green-50 text-green-700" : "bg-amber-100 text-amber-800")}>{item.isPublished ? t.live : t.notLive}</span>
                  <span className={cn("rounded-full px-2 py-0.5", item.consent ? "bg-navy-50 text-navy-700" : "border border-border text-ink-muted")}>{item.consent ? t.consentGiven : t.noConsent}</span>
                  {item.reviewId ? <span className="rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">{t.fromReviewChip}</span> : null}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" aria-label={`${t.moveUp}: ${item.name || t.untitled}`} disabled={pending || i === 0} onClick={() => act(() => moveTestimonialAction({ id: item.id, direction: "up" }), t.moved)}>
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${t.moveDown}: ${item.name || t.untitled}`}
                  disabled={pending || i === items.length - 1}
                  onClick={() => act(() => moveTestimonialAction({ id: item.id, direction: "down" }), t.moved)}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button variant="outline" size="sm" aria-label={`${t.edit}: ${item.name || t.untitled}`} disabled={pending} onClick={() => open(item)}>
                  <Pencil aria-hidden="true" />
                  {t.edit}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-(--radius-lg) border border-dashed border-border p-5 text-sm text-ink-muted">{t.empty}</p>
      )}

      {editing ? (
        <form
          className="space-y-4 rounded-(--radius-lg) border border-navy-700 bg-surface p-5"
          data-testid="testimonial-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-lg font-semibold">{editing === "new" ? t.newTitle : t.editTitle}</h2>
          <div className="space-y-1 text-sm">
            <label htmlFor="testimonial-review" className="block font-semibold">
              {t.fromReview}
            </label>
            <select id="testimonial-review" aria-describedby="testimonial-review-hint" value={draft.reviewId ?? ""} onChange={(e) => pickReview(e.target.value)} className={fieldClass}>
              <option value="">{t.fromReviewNone}</option>
              {draft.reviewId && !linked ? <option value={draft.reviewId}>{t.fromReviewChip}</option> : null}
              {reviews.map((r) => (
                <option key={r.id} value={r.id}>
                  {`${stars(r.rating)} · ${r.comment.length > 60 ? `${r.comment.slice(0, 60)}…` : r.comment} · ${r.service} · ${r.when}`}
                </option>
              ))}
            </select>
            <p id="testimonial-review-hint" className="text-xs text-ink-muted">
              {t.fromReviewHint}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-semibold">{t.name}</span>
              <input value={draft.name} maxLength={TESTIMONIAL_NAME_MAX} onChange={(e) => set("name", e.target.value)} className={fieldClass} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-semibold">{t.city}</span>
              <select value={draft.city ?? ""} onChange={(e) => set("city", e.target.value || null)} className={fieldClass}>
                <option value="">{t.noCity}</option>
                {CITIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c[locale]}
                  </option>
                ))}
              </select>
            </label>
            <div className="space-y-1 text-sm">
              <label htmlFor="testimonial-rating" className="block font-semibold">
                {t.rating}
              </label>
              <select id="testimonial-rating" value={draft.rating} disabled={draft.reviewId !== null} onChange={(e) => set("rating", Number(e.target.value))} className={fieldClass}>
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {stars(n)}
                  </option>
                ))}
              </select>
              {draft.reviewId ? <p className="text-xs text-ink-muted">{t.ratingFromReview}</p> : null}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(["en", "hi"] as const).map((lang) => {
              const key = lang === "en" ? "textEn" : "textHi";
              return (
                <div key={lang} className="space-y-1 text-sm">
                  <label htmlFor={`testimonial-${key}`} className="block font-semibold">
                    {t.text} · {lang === "en" ? t.english : t.hindi}
                  </label>
                  <textarea id={`testimonial-${key}`} lang={lang} rows={4} value={draft[key]} maxLength={TESTIMONIAL_TEXT_MAX} onChange={(e) => set(key, e.target.value)} className={fieldClass} />
                  <p className="text-end text-xs text-ink-muted tabular-nums">
                    {draft[key].length} / {TESTIMONIAL_TEXT_MAX}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="space-y-2">
            <label className="block space-y-1 text-sm">
              <span className="font-semibold">{t.photo}</span>
              <select value={draft.photoAssetId ?? ""} onChange={(e) => set("photoAssetId", e.target.value || null)} className={fieldClass}>
                <option value="">{t.noPhoto}</option>
                {media.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail of a library image
              <img src={`/api/files/${photo.id}`} alt={photo.altEn} width={64} height={Math.round((64 * photo.height) / photo.width)} className="rounded-md border border-border" />
            ) : null}
            <p className="text-xs text-ink-muted">
              {t.photoHint}{" "}
              <Link href={libraryHref} className="font-semibold text-navy-700 hover:underline">
                {t.openLibrary}
              </Link>
            </p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={draft.consent} onChange={(e) => set("consent", e.target.checked)} className="mt-0.5 size-4 accent-navy-700" />
            <span className="font-semibold">{t.consent}</span>
          </label>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="testimonial-live"
              type="checkbox"
              aria-describedby="testimonial-live-hint"
              checked={draft.isPublished}
              disabled={!canPublish}
              onChange={(e) => set("isPublished", e.target.checked)}
              className="mt-0.5 size-4 accent-navy-700"
            />
            <div>
              <label htmlFor="testimonial-live" className="font-semibold">
                {t.liveLabel}
              </label>
              <p id="testimonial-live-hint" className="text-xs text-ink-muted">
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
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => act(() => deleteTestimonialAction(editing), t.deleted, close)}>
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

