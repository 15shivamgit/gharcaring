"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { FAQ_A_MAX, FAQ_CATEGORIES, FAQ_PLACES, FAQ_Q_MAX, type FaqCategory, type FaqItem, type FaqPlace } from "@/lib/cms/faqs";
import type { TokenValues } from "@/lib/cms/tokens";
import { adoptBuiltinFaqsAction, deleteFaqAction, moveFaqAction, saveFaqAction } from "@/lib/actions/admin-cms-lists";
import { errorText } from "@/components/admin/kit/use-runner";
import { MarkdownField, type InsertItem } from "@/components/admin/markdown-field";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * Website → FAQs (AC-T12, 09 §7.3 "How AC-T12 builds it"): the questions by category, Move up /
 * down, and one form below the list for a new question or the one being edited. A question that
 * is not live is a draft; "Live on the website" publishes it (checked on the server first).
 * While the CMS has none, the built-in questions are listed with "Start editing these".
 */

type T = Messages["admin"]["faqs"];
type Errors = Messages["errors"];
export type AdminFaqView = FaqItem & { updatedAt: string };
type Draft = Omit<FaqItem, "id" | "sort">;
type Notice = { tone: "error" | "success"; text: string; fields?: string[] };

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700";
const empty: Draft = { category: "booking", qEn: "", qHi: "", aEn: "", aHi: "", showOn: ["faq"], serviceId: null, isPublished: false };

/** "aHi" → "Answer · हिंदी", "showOn" → "Show on". */
export function faqFieldLabel(field: string, t: T): string {
  if (field === "showOn") return t.showOn;
  const lang = field.endsWith("Hi") ? t.hindi : t.english;
  const name = { q: t.question, a: t.answer, tokens: t.tokens, placeholders: t.placeholders }[field.slice(0, -2)] ?? field;
  return `${name} · ${lang}`;
}

export function FaqManager({
  faqs,
  builtin,
  categories,
  services,
  values,
  insert,
  canPublish,
  t,
  te,
  tm,
}: {
  faqs: AdminFaqView[];
  /** The built-in questions (shown while `faqs` is empty). */
  builtin: FaqItem[];
  categories: Record<FaqCategory, string>;
  services: { id: string; name: string }[];
  values: Record<"en" | "hi", TokenValues>;
  insert: InsertItem[];
  canPublish: boolean;
  t: T;
  te: Errors;
  tm: Messages["admin"]["pageEditor"]["markdown"];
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
          setNotice({ tone: "error", text: t.incomplete, fields: result.detail.split(",").map((f) => faqFieldLabel(f, t)) });
        } else {
          setNotice({ tone: "error", text: errorText(result.code, te) });
        }
      } catch {
        setNotice({ tone: "error", text: navigator.onLine ? te.generic : te.network });
      }
    });
  }

  function open(item: AdminFaqView | null) {
    setNotice(null);
    setConfirming(false);
    setEditing(item ? item.id : "new");
    setDraft(item ? { category: item.category, qEn: item.qEn, qHi: item.qHi, aEn: item.aEn, aHi: item.aHi, showOn: item.showOn, serviceId: item.serviceId, isPublished: item.isPublished } : empty);
    setLoaded(item ? item.updatedAt : null);
  }

  const close = () => setEditing(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const toggle = (place: FaqPlace) => set("showOn", draft.showOn.includes(place) ? draft.showOn.filter((p) => p !== place) : FAQ_PLACES.filter((p) => p === place || draft.showOn.includes(p)));
  const serviceName = (id: string | null) => (id ? (services.find((s) => s.id === id)?.name ?? "—") : t.allServices);

  function save() {
    const input = { ...draft, ...(editing !== "new" ? { id: editing } : {}), loaded };
    act(() => saveFaqAction(input), t.saved, close);
  }

  const status = notice ? (
    <div role={notice.tone === "error" ? "alert" : "status"} className={cn("rounded-md p-3 text-sm", notice.tone === "error" ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700")}>
      <p className="font-semibold">{notice.text}</p>
      {notice.fields ? (
        <ul className="mt-1 list-disc ps-5" data-testid="faq-problems">
          {notice.fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;

  if (faqs.length === 0) {
    return (
      <div className="space-y-4">
        {status}
        <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-5" data-testid="faq-builtin">
          <h2 className="text-lg font-semibold">{t.builtinTitle}</h2>
          <p className="text-sm text-ink-muted">{t.builtinBody}</p>
          {canPublish ? (
            <Button disabled={pending} onClick={() => act(() => adoptBuiltinFaqsAction(), t.adopted)}>
              {t.adopt}
            </Button>
          ) : (
            <p className="text-sm text-ink-muted">{t.adoptNoRights}</p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FAQ_CATEGORIES.map((c) => (
              <div key={c} className="min-w-0 space-y-1">
                <h3 className="text-sm font-bold text-ink-muted">{categories[c]}</h3>
                <ul className="list-disc ps-5 text-sm">
                  {builtin
                    .filter((f) => f.category === c)
                    .map((f) => (
                      <li key={f.id}>{f.qEn}</li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => open(null)} disabled={pending}>
          <Plus aria-hidden="true" />
          {t.newQuestion}
        </Button>
      </div>
      {editing ? null : status}
      {FAQ_CATEGORIES.map((c) => {
        const items = faqs.filter((f) => f.category === c);
        return (
          <section key={c} className="space-y-2" aria-labelledby={`faq-cat-${c}`}>
            <h2 id={`faq-cat-${c}`} className="text-sm font-bold tracking-wide text-ink-muted uppercase">
              {categories[c]}
            </h2>
            {items.length ? (
              <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
                {items.map((f, i) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-3" data-testid={`faq-row-${f.id}`}>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-semibold">{f.qEn || <span className="text-ink-muted">{t.untitled}</span>}</p>
                      <p className="flex flex-wrap gap-1 text-xs">
                        <span className={cn("rounded-full px-2 py-0.5 font-semibold", f.isPublished ? "bg-green-50 text-green-700" : "bg-amber-100 text-amber-800")}>{f.isPublished ? t.live : t.notLive}</span>
                        {f.showOn.map((p) => (
                          <span key={p} className="rounded-full bg-navy-50 px-2 py-0.5 text-navy-700">
                            {t.places[p]}
                          </span>
                        ))}
                        {f.showOn.includes("service") ? <span className="rounded-full border border-border px-2 py-0.5 text-ink-muted">{serviceName(f.serviceId)}</span> : null}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" aria-label={`${t.moveUp}: ${f.qEn}`} disabled={pending || i === 0} onClick={() => act(() => moveFaqAction({ id: f.id, direction: "up" }), t.moved)}>
                        <ArrowUp aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`${t.moveDown}: ${f.qEn}`}
                        disabled={pending || i === items.length - 1}
                        onClick={() => act(() => moveFaqAction({ id: f.id, direction: "down" }), t.moved)}
                      >
                        <ArrowDown aria-hidden="true" />
                      </Button>
                      <Button variant="outline" size="sm" aria-label={`${t.edit}: ${f.qEn}`} disabled={pending} onClick={() => open(f)}>
                        <Pencil aria-hidden="true" />
                        {t.edit}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">{t.emptyCategory}</p>
            )}
          </section>
        );
      })}

      {editing ? (
        <form
          className="space-y-4 rounded-(--radius-lg) border border-navy-700 bg-surface p-5"
          data-testid="faq-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="text-lg font-semibold">{editing === "new" ? t.newTitle : t.editTitle}</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="font-semibold">{t.category}</span>
              <select value={draft.category} onChange={(e) => set("category", e.target.value as FaqCategory)} className={fieldClass}>
                {FAQ_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categories[c]}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="space-y-1 text-sm">
              <legend className="font-semibold">{t.showOn}</legend>
              {FAQ_PLACES.map((p) => (
                <label key={p} className="flex items-center gap-2">
                  <input type="checkbox" checked={draft.showOn.includes(p)} onChange={() => toggle(p)} className="size-4 accent-navy-700" />
                  {t.places[p]}
                </label>
              ))}
            </fieldset>
            <div className="space-y-1 text-sm">
              <label htmlFor="faq-service" className="block font-semibold">
                {t.service}
              </label>
              <select
                id="faq-service"
                aria-describedby="faq-service-hint"
                value={draft.serviceId ?? ""}
                disabled={!draft.showOn.includes("service")}
                onChange={(e) => set("serviceId", e.target.value || null)}
                className={fieldClass}
              >
                <option value="">{t.allServices}</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <p id="faq-service-hint" className="text-xs text-ink-muted">
                {t.serviceHint}
              </p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {(["en", "hi"] as const).map((lang) => {
              const key = lang === "en" ? "En" : "Hi";
              const name = lang === "en" ? t.english : t.hindi;
              return (
                <div key={lang} className="space-y-3" data-testid={`faq-${lang}`}>
                  <p className="text-xs font-bold text-ink-muted uppercase">{name}</p>
                  <label className="block space-y-1 text-sm">
                    <span className="font-semibold">{t.question}</span>
                    <input lang={lang} value={draft[`q${key}`]} maxLength={FAQ_Q_MAX} onChange={(e) => set(`q${key}`, e.target.value)} className={fieldClass} />
                  </label>
                  <MarkdownField label={t.answer} lang={lang} value={draft[`a${key}`]} onChange={(v) => set(`a${key}`, v.slice(0, FAQ_A_MAX))} insert={insert} values={values[lang]} t={tm} />
                </div>
              );
            })}
          </div>
          <div className="flex items-start gap-2 text-sm">
            <input
              id="faq-live"
              type="checkbox"
              aria-describedby="faq-live-hint"
              checked={draft.isPublished}
              disabled={!canPublish}
              onChange={(e) => set("isPublished", e.target.checked)}
              className="mt-0.5 size-4 accent-navy-700"
            />
            <div>
              <label htmlFor="faq-live" className="font-semibold">
                {t.liveLabel}
              </label>
              <p id="faq-live-hint" className="text-xs text-ink-muted">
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
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => act(() => deleteFaqAction(editing), t.deleted, close)}>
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
