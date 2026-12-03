"use client";

import { useCallback, useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import { ISSUE_NOTE_MAX } from "@/lib/validation/booking";
import { loadDraft, saveDraft, type BookingDraft } from "@/lib/booking/draft";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FormMessage } from "@/components/auth/form-message";
import { PhotoPicker } from "./photo-picker";

export type IssueOption = { value: string; label: string };

type Props = {
  service: string;
  issues: IssueOption[];
  nextHref: string;
  t: Messages["book"];
  /** Server-rendered "Usual repair prices" block. */
  rates: ReactNode;
};

/** Wizard step 1 (FR-C-06/07): quick-pick issues, optional note, optional photos. */
export function ProblemStep(props: Props) {
  // The draft lives in sessionStorage, so render the form only in the browser.
  const hydrated = useHydrated();
  if (!hydrated) return <ProblemSkeleton label={props.t.loading} />;
  return <ProblemForm {...props} />;
}

function ProblemForm({ service, issues, nextHref, t, rates }: Props) {
  const router = useRouter();
  const noteId = useId();
  const errorId = useId();
  const [draft, setDraft] = useState<BookingDraft>(() => loadDraft(service));
  const [showError, setShowError] = useState(false);
  const [photoCount, setPhotoCount] = useState(0);
  const onPhotoCount = useCallback((n: number) => setPhotoCount(n), []);

  const update = (next: BookingDraft) => {
    setDraft(next);
    saveDraft(service, next);
    if (showError) setShowError(false);
  };
  const toggle = (value: string) =>
    update({ ...draft, issues: draft.issues.includes(value) ? draft.issues.filter((i) => i !== value) : [...draft.issues, value] });

  const valid = draft.issues.length > 0 || draft.note.trim().length >= 3;

  function next(event: React.FormEvent) {
    event.preventDefault();
    if (!valid) return setShowError(true);
    saveDraft(service, draft);
    router.push(nextHref);
  }

  return (
    <form onSubmit={next} className="space-y-6" noValidate data-photos={photoCount}>
      <fieldset className="space-y-3" aria-describedby={showError ? errorId : undefined}>
        <legend className="text-lg font-semibold">{t.problemTitle}</legend>
        <p className="text-sm text-ink-muted">{t.problemHint}</p>
        <div className="flex flex-wrap gap-2">
          {issues.map((issue) => {
            const on = draft.issues.includes(issue.value);
            return (
              <button
                key={issue.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(issue.value)}
                className={
                  on
                    ? "inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 border-navy-700 bg-navy-700 px-4 text-sm font-semibold text-white"
                    : "inline-flex min-h-11 items-center gap-1.5 rounded-full border-2 border-border bg-surface px-4 text-sm font-medium text-ink hover:border-navy-700"
                }
              >
                {on ? <Check aria-hidden="true" className="size-4" /> : null}
                {issue.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {rates}

      <div className="space-y-2">
        <label htmlFor={noteId} className="block font-semibold">
          {t.noteLabel}
        </label>
        <textarea
          id={noteId}
          value={draft.note}
          maxLength={ISSUE_NOTE_MAX}
          rows={3}
          placeholder={t.notePlaceholder}
          onChange={(e) => update({ ...draft, note: e.target.value })}
          className="w-full rounded-[var(--radius-md)] border border-border bg-surface px-3 py-2.5 text-base focus:border-navy-700 focus:outline-none"
        />
        <p className="text-right text-xs text-ink-muted tabular-nums" aria-live="polite">
          {fmt(t.noteCount, { count: draft.note.length, max: ISSUE_NOTE_MAX })}
        </p>
      </div>

      <PhotoPicker service={service} t={t} onCountChange={onPhotoCount} />

      <div className="sticky bottom-20 z-10 space-y-2 bg-bg/95 pt-2 pb-1 md:bottom-4">
        {showError ? (
          <FormMessage id={errorId} tone="error">
            {t.needProblem}
          </FormMessage>
        ) : null}
        <Button type="submit" variant="cta" block size="lg">
          {t.continue}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

function ProblemSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label={label}>
      <Skeleton className="h-6 w-48" />
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-28 rounded-full" />
        ))}
      </div>
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}
