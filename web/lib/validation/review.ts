import { z } from "zod";
import { HIDE_REASON_MAX, REVIEW_COMMENT_MAX, REVIEW_MAX_TAGS, tagsForRating, type ReviewTag } from "@/lib/reviews/rules";

/*
 * Review inputs (P6-T06, 06 §14), shared by lib/services/reviews.ts and the rating screen (P6-T07).
 */

const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((s) => (s?.trim() ? s.trim() : null))
    .pipe(z.string().max(max, "tooLong").nullable());

export const submitReviewInput = z
  .object({
    rating: z.number().int().min(1).max(5),
    tags: z
      .array(z.string())
      .max(REVIEW_MAX_TAGS)
      .nullish()
      .transform((tags) => tags ?? []),
    comment: optionalText(REVIEW_COMMENT_MAX),
  })
  .superRefine((input, ctx) => {
    const allowed: readonly string[] = tagsForRating(input.rating);
    if (new Set(input.tags).size !== input.tags.length) ctx.addIssue({ code: "custom", path: ["tags"], message: "repeated" });
    if (input.tags.some((tag) => !allowed.includes(tag))) ctx.addIssue({ code: "custom", path: ["tags"], message: "notForRating" });
  })
  .transform((input) => ({ ...input, tags: input.tags as ReviewTag[] }));
export type SubmitReviewInput = z.input<typeof submitReviewInput>;

export const setReviewHiddenInput = z.object({
  hidden: z.boolean(),
  reason: optionalText(HIDE_REASON_MAX),
});
