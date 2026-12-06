import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { Stars } from "./stars";

type T = Messages["reviews"];

/** "Very bad" … "Excellent" for 1–5 stars. */
export function starWord(t: T, rating: number): string {
  return t.words[String(rating) as keyof T["words"]] ?? String(rating);
}

/** A tag's label in the page's language; an unknown key as is. */
export function tagLabel(t: T, tag: string): string {
  return t.tags[tag as keyof T["tags"]] ?? tag;
}

/** One review's stars, word, tags and comment (P6-T07): the customer's own, the technician's list, staff. */
export function ReviewSummary({ rating, tags, comment, t }: { rating: number; tags: string[]; comment: string | null; t: T }) {
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2">
        <Stars rating={rating} label={fmt(t.starAria, { n: rating, word: starWord(t, rating) })} />
        <span className="text-sm font-semibold">{starWord(t, rating)}</span>
      </p>
      {tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={rating >= 4 ? t.tagsGood : t.tagsBad}>
          {tags.map((tag) => (
            <li key={tag} className="rounded-full bg-navy-50 px-2.5 py-0.5 text-xs font-medium text-navy-700">
              {tagLabel(t, tag)}
            </li>
          ))}
        </ul>
      ) : null}
      {comment ? <p className="text-sm whitespace-pre-line text-ink">{comment}</p> : null}
    </div>
  );
}
