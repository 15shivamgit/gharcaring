"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useOffline } from "next/offline";
import { Check, Loader2, Star } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { submitReviewAction } from "@/lib/actions/reviews";
import { REVIEW_COMMENT_MAX, tagsForRating, type ReviewTag } from "@/lib/reviews/rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { starWord, tagLabel } from "./review-summary";

type Problem = keyof Messages["errors"] | "pickStars";

/**
 * The rate page's form (P6-T07, 06 §14). Stars are a radio group (big targets; arrows move),
 * the tags follow the stars (good ones for 4–5, what went wrong for 1–3; switching sets clears
 * them), and an optional comment. Sent once; on success the booking opens with "Thank you".
 * The service checks everything again (owner, completed, 30 days, only once).
 */
export function ReviewForm({ bookingId, doneHref, t, te }: { bookingId: string; doneHref: string; t: Messages["reviews"]; te: Messages["errors"] }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const offline = useOffline(); // P6-T08: sending needs the network
  const id = useId();
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<ReviewTag[]>([]);
  const [comment, setComment] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const choose = (n: number) => {
    if (rating && n >= 4 !== rating >= 4) setTags([]); // the other set of tags
    setRating(n);
    setProblem(null);
  };
  const toggle = (tag: ReviewTag) => setTags((now) => (now.includes(tag) ? now.filter((x) => x !== tag) : [...now, tag]));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!rating) {
      setProblem("pickStars");
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await submitReviewAction(bookingId, { rating, tags, comment });
        if (result.ok) {
          router.replace(`${doneHref}?rated=1`);
          return;
        }
        setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
        if (result.code === "ALREADY_REVIEWED" || result.code === "REVIEW_WINDOW_CLOSED" || result.code === "NOT_ALLOWED") router.refresh();
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const tagSet = rating ? tagsForRating(rating) : [];
  return (
    // From lg: stars and tags on the left, the comment on the right, Submit below both.
    <form onSubmit={submit} className="space-y-6 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-6 lg:space-y-0" noValidate>
      <fieldset className="space-y-2 lg:col-start-1 lg:row-start-1">
        <legend className="text-sm font-semibold">{t.starsLabel}</legend>
        <div className="flex items-center gap-1" data-testid="star-input">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="relative grid size-12 cursor-pointer place-items-center rounded-md has-focus-visible:outline-2 has-focus-visible:outline-navy-700">
              <input
                type="radio"
                name={`${id}-rating`}
                value={n}
                checked={rating === n}
                onChange={() => choose(n)}
                aria-label={fmt(t.starAria, { n, word: starWord(t, n) })}
                className="sr-only"
              />
              <Star aria-hidden="true" className={cn("size-9 transition-colors", n <= rating ? "fill-orange-500 text-orange-500" : "text-ink-subtle")} />
            </label>
          ))}
        </div>
        <p className="h-5 text-sm font-semibold text-ink" aria-live="polite" data-testid="star-word">
          {rating ? starWord(t, rating) : ""}
        </p>
      </fieldset>

      {rating ? (
        <fieldset className="space-y-2 lg:col-start-1 lg:row-start-2">
          <legend className="text-sm font-semibold">{rating >= 4 ? t.tagsGood : t.tagsBad}</legend>
          <p className="text-xs text-ink-muted">{t.tagsHint}</p>
          <div className="flex flex-wrap gap-2">
            {tagSet.map((tag) => {
              const on = tags.includes(tag);
              return (
                <label
                  key={tag}
                  className={cn(
                    "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-navy-700",
                    on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink",
                  )}
                >
                  <input type="checkbox" checked={on} onChange={() => toggle(tag)} className="sr-only" />
                  {on ? <Check aria-hidden="true" className="size-4" /> : null}
                  {tagLabel(t, tag)}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div className="space-y-1.5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <label htmlFor={`${id}-comment`} className="text-sm font-semibold">
          {t.comment}
        </label>
        <textarea
          id={`${id}-comment`}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={REVIEW_COMMENT_MAX}
          rows={4}
          placeholder={t.commentHint}
          className="w-full rounded-md border border-border bg-surface p-3 text-base focus:border-navy-700"
        />
        <p className="text-right text-xs text-ink-muted tabular-nums">{fmt(t.commentCount, { n: comment.length, max: REVIEW_COMMENT_MAX })}</p>
      </div>

      {problem ? (
        <FormMessage tone="error" className="lg:col-span-2">
          {problem === "pickStars" ? t.pickStars : te[problem]}
        </FormMessage>
      ) : null}
      <Button type="submit" variant="cta" size="lg" block disabled={!hydrated || pending || offline} className="lg:col-span-2 lg:w-auto lg:min-w-64 lg:justify-self-start">
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {t.submit}
      </Button>
    </form>
  );
}
