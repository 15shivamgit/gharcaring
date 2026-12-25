import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Star } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getOwnReviews } from "@/lib/data/reviews";
import { formatDateIST } from "@/lib/utils/dates";
import { EmptyState } from "@/components/shared/empty-state";
import { ReviewSummary } from "@/components/reviews/review-summary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.reviewsTitle };
}

/**
 * My reviews (P6-T07, FR-M-15, 08 §1.4): the technician's average and count, how many of each
 * star, and the latest 50 visible reviews — never who wrote them; hidden ones are left out.
 */
export default async function PartnerReviewsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale);
  const mine = await getOwnReviews(session.actor);
  const p = t.partner;
  const most = Math.max(1, ...Object.values(mine.stars));

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/partner/profile`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {p.reviewsBack}
      </Link>
      <h1 className="text-2xl font-bold">{p.reviewsTitle}</h1>

      {/* Wide screens: the star summary in a side column, the reviews beside it. */}
      <div className="space-y-5 lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
        <section className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:sticky lg:top-20" data-testid="reviews-summary">
          <p className="flex items-center gap-2 text-lg font-bold">
            <Star aria-hidden="true" className="size-5 fill-orange-500 text-orange-500" />
            {mine.ratingCount > 0 ? fmt(p.reviewsSummary, { avg: mine.ratingAvg.toFixed(1), count: mine.ratingCount }) : p.reviewsNone}
          </p>
          {mine.ratingCount > 0 ? (
            <ul className="space-y-1.5">
              {([5, 4, 3, 2, 1] as const).map((n) => (
                <li key={n} className="flex items-center gap-2 text-sm" aria-label={fmt(p.reviewsStarsAria, { n, count: mine.stars[n] })}>
                  <span aria-hidden="true" className="w-8 shrink-0 font-medium tabular-nums">
                    {fmt(p.reviewsStars, { n })}
                  </span>
                  <span aria-hidden="true" className="h-2 flex-1 overflow-hidden rounded-full bg-navy-50">
                    <span className="block h-full rounded-full bg-orange-500" style={{ width: `${(mine.stars[n] / most) * 100}%` }} />
                  </span>
                  <span aria-hidden="true" className="w-6 shrink-0 text-right text-ink-muted tabular-nums">
                    {mine.stars[n]}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        {mine.reviews.length === 0 ? (
          <EmptyState icon={Star} title={p.reviewsNone} body={p.reviewsEmpty} />
        ) : (
          <section aria-labelledby="latest-reviews" className="space-y-3">
            <h2 id="latest-reviews" className="font-semibold">
              {p.reviewsLatest}
            </h2>
            <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {mine.reviews.map((r) => (
                <li key={r.bookingId} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="partner-review">
                  <ReviewSummary rating={r.rating} tags={r.tags} comment={r.comment} t={t.reviews} />
                  <p className="text-xs text-ink-muted">
                    {locale === "hi" ? r.category.nameHi : r.category.nameEn} · {formatDateIST(r.createdAt, locale)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
