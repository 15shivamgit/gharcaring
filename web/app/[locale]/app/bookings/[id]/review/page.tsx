import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getOwnReview } from "@/lib/data/reviews";
import { reviewBlock } from "@/lib/reviews/rules";
import { isAppError } from "@/lib/errors";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ReviewForm } from "@/components/reviews/review-form";
import { ReviewSummary } from "@/components/reviews/review-summary";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.reviews.title };
}

/**
 * Rate the technician (P6-T07, FR-C-19, 06 §14): stars, tags and a comment, once, up to 30 days
 * after the visit. Already rated: what they gave. Not completed or too late: why.
 */
export default async function ReviewPage({ params }: PageProps<"/[locale]/app/bookings/[id]/review">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  let booking;
  try {
    booking = await getBookingForCustomer(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const review = await getOwnReview(session.actor, id);
  const block = reviewBlock(booking, { reviewed: review !== null });
  const service = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const name = booking.mechanic?.fullName ?? null;
  const tr = t.reviews;
  const back = `/${locale}/app/bookings/${booking.id}`;

  return (
    <div className="space-y-5">
      <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {tr.backToBooking}
      </Link>

      <header className="flex items-center gap-3">
        <ServiceIcon icon={booking.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{tr.title}</h1>
          <p className="text-sm text-ink-muted">{name ? fmt(tr.intro, { name, service }) : fmt(tr.introNoName, { service })}</p>
        </div>
      </header>

      {review ? (
        <section aria-labelledby="your-rating" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="own-review">
          <h2 id="your-rating" className="font-semibold">
            {tr.yours}
          </h2>
          <ReviewSummary rating={review.rating} tags={review.tags} comment={review.comment} t={tr} />
          {review.isHidden ? <p className="text-xs text-ink-muted">{tr.hiddenNote}</p> : null}
        </section>
      ) : block ? (
        <p className="flex items-start gap-2 rounded-md bg-navy-50 p-3 text-sm text-navy-700" data-testid="review-blocked">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {block === "not_completed" ? tr.notYet : tr.closed}
        </p>
      ) : (
        <ReviewForm bookingId={booking.id} doneHref={back} t={tr} te={t.errors} />
      )}
    </div>
  );
}
