"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { CmsPageType } from "@/lib/db/schema/enums";
import { slugProblem } from "@/lib/cms/pages";
import { createPageAction } from "@/lib/actions/admin-cms";
import { errorText } from "@/components/admin/kit/use-runner";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/** "New page" (AC-T11): web address, type and English title; opens the editor on success. */
export function NewPageForm({ base, t, te }: { base: string; t: Messages["admin"]["pages"]; te: Messages["errors"] }) {
  const router = useRouter();
  const [slug, setSlug] = useState("");
  const [type, setType] = useState<CmsPageType>("info");
  const [title, setTitle] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

  function create() {
    const clean = slug.trim().toLowerCase();
    const local = slugProblem(clean);
    if (local) return setProblem(local === "taken" ? t.slugTaken : t.slugRule);
    if (!title.trim()) return setProblem(t.titleRequired);
    setProblem(null);
    start(async () => {
      try {
        const result = await createPageAction({ slug: clean, type, titleEn: title });
        if (result.ok) router.push(`${base}/${result.value.slug}`);
        else setProblem(result.code === "SLUG_TAKEN" ? t.slugTaken : errorText(result.code, te));
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    <form
      className="grid gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 md:grid-cols-[1fr_auto_1fr_auto] md:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
      data-testid="new-page"
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t.slug}
        <span className="flex items-center gap-1 text-ink-muted">
          /
          <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="careers" maxLength={80} className={fieldClass} />
        </span>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t.type}
        <select value={type} onChange={(e) => setType(e.target.value as CmsPageType)} className={fieldClass}>
          <option value="info">{t.types.info}</option>
          <option value="legal">{t.types.legal}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        {t.titleEn}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={fieldClass} />
      </label>
      <Button type="submit" disabled={pending}>
        <Plus aria-hidden="true" className="size-4" />
        {t.create}
      </Button>
      {problem ? (
        <FormMessage tone="error" className="md:col-span-4">
          {problem}
        </FormMessage>
      ) : null}
    </form>
  );
}
