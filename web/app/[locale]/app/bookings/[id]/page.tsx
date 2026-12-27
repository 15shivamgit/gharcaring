import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, LifeBuoy, MapPin, MessageSquareWarning, Star } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getJourneyLocation } from "@/lib/data/tracking";
import { getOwnReview } from "@/lib/data/reviews";
import { reviewBlock } from "@/lib/reviews/rules";
import { getOwnComplaint } from "@/lib/data/complaints";
import { complaintBlock } from "@/lib/complaints/rules";
import { ComplaintCard } from "@/components/complaints/complaint-card";
import { getRevisitInfo } from "@/lib/data/warranty";
import { RevisitCard } from "@/components/booking/revisit-card";
import { isLiveStatus } from "@/lib/tracking/live";
import { getSetting } from "@/lib/data/settings";
import { canCancel, canReschedule, cancellationFeeFor, feePayableOnline, isFinal } from "@/lib/bookings/state";
import { buildTimeline } from "@/lib/bookings/timeline";
import { labelledBookableDays, markFull } from "@/lib/booking/days";
import { fullSlotsByCity } from "@/lib/data/slot-capacity";
import { isAppError } from "@/lib/errors";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";
import { FormMessage } from "@/components/auth/form-message";
import { BookingTimeline } from "@/components/booking/booking-timeline";
import { MechanicCard } from "@/components/booking/mechanic-card";
import { OtpDisplay } from "@/components/booking/otp-display";
import { StartCodeMemory } from "@/components/booking/start-code-memory";
import { RememberBookings } from "@/components/offline/remember-bookings";
import { snapshotOf } from "@/lib/offline/bookings";
import { BookingActions } from "@/components/booking/booking-actions";
import { BookingStatusWatcher } from "@/components/booking/booking-status-watcher";
import { JourneyLive } from "@/components/booking/journey-live";
import { PushCard } from "@/components/push/push-card";
import { vapidPublicKey } from "@/lib/push/vapid";
import { EstimateCard } from "@/components/booking/estimate-card";
import { EstimateResponse } from "@/components/booking/estimate-response";
import { ScrapOfferCard } from "@/components/booking/scrap-offer-card";
import { ScrapOfferResponse } from "@/components/booking/scrap-offer-response";
import { PaymentReceipt } from "@/components/booking/payment-receipt";
import { PayOnline } from "@/components/booking/pay-online";
import { getPaymentsProvider } from "@/lib/payments/provider";
import { MIN_ORDER_PAISE } from "@/lib/payments/razorpay";
import { HelpSheet } from "@/components/support/help-sheet";
import { ReviewSummary } from "@/components/reviews/review-summary";
import { buttonVariants } from "@/components/ui/button";
import { helpSheetProps } from "@/lib/support/help-props";
import { mapsEnabled } from "@/lib/maps";
import { StaticMap } from "@/components/map/static-map";
import { daysUpTo, planReceiptNo, planVisitReturns } from "@/lib/plans/purchase";
import { ChatButton } from "@/components/chat/chat-button";
import { chatBadge } from "@/lib/services/chat";
import { firstName } from "@/lib/tracking/public";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.app.bookingsTitle };
}

async function load(actor: Parameters<typeof getBookingForCustomer>[0], id: string) {
  try {
    return await getBookingForCustomer(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

/**
 * Booking detail (P2-T07, FR-C-10/12/13/15/16/17): status, technician card with Call (P3-T11; or
 * "finding…"), the start code from `assigned` until the job starts (P3-T11), the repair estimate
 * with Approve / Reject (P3-T09), what's left to pay (with Pay online, P7-T02) or the payment
 * receipt (P3-T10), timeline,
 * summary, photos, help, and Cancel / Reschedule when the rules allow them.
 * BookingStatusWatcher polls the status and refreshes the page when it changes (P2-T08). While the
 * technician is on the way or has arrived, the live tracking card (P5-T06) polls the live location
 * instead — its answer carries the status — so the page still makes one request every ~10 s.
 * Once completed: Rate your technician, or the rating given (P6-T07, 06 §14). What the offline page
 * needs — status, when, address, the technician and their number while shown — is kept on the
 * phone (P6-T08, ADR-031).
 */
export default async function BookingDetailPage({ params, searchParams }: PageProps<"/[locale]/app/bookings/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const [booking, lateFee, enabled, carryToNext] = await Promise.all([
    load(session.actor, id),
    getSetting("late_cancel_fee_paise"),
    getSetting("slots_enabled"),
    getSetting("late_cancel_fee_next_booking"),
  ]);
  const [help, live, review, complaint, revisit, chat] = await Promise.all([
    helpSheetProps(locale, booking.code),
    isLiveStatus(booking.status) ? getJourneyLocation(session.actor, booking.id) : null,
    booking.status === "completed" ? getOwnReview(session.actor, booking.id) : null,
    booking.status === "completed" ? getOwnComplaint(session.actor, booking.id) : null,
    getRevisitInfo(session.actor, booking.id),
    chatBadge(session.actor, booking.id),
  ]);
  // A re-visit staff rejected (P8-T13): cancelled by GharCare with the `revisit_rejected` event.
  const rejectedReason =
    booking.isWarrantyRevisit && booking.status === "cancelled" && booking.events.some((e) => e.event === "revisit_rejected") ? (booking.cancelReason ?? "—") : null;
  const canRate = booking.status === "completed" && reviewBlock(booking, { reviewed: review !== null }) === null;
  // Report a problem (P8-T03, 06 §15): once, up to 7 days after the visit.
  const canReport = complaintBlock(booking, { exists: complaint !== null }) === null;
  const name = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const a = booking.addressSnapshot;
  // A scrap pickup (P8-T18, 06 §16): an offer to accept instead of an estimate, and never a bill.
  const scrap = booking.serviceKind === "scrap";
  const tb = scrap ? { ...t.bookings, timeline: { ...t.bookings.timeline, ...t.scrap.timeline } } : t.bookings;
  const statusLabel = (scrap && t.scrap.status[booking.status as keyof typeof t.scrap.status]) || t.status[booking.status];

  const fee = cancellationFeeFor(booking.status, "customer", lateFee, booking.serviceKind);
  // P9-T09 (06 §18.3): a plan visit — no visit fee; cancelling before the start gives the visit back.
  const planReceipt = booking.customerPlanId ? planReceiptNo(booking.customerPlanId) : null;
  const cancel = canCancel(booking.status, "customer") ? { fee: fee > 0 ? formatINR(fee, locale) : null, planBack: planVisitReturns(booking) } : null;
  const rescheduleDays = canReschedule(booking.status) ? labelledBookableDays(enabled, { locale, today: t.book.today, tomorrow: t.book.tomorrow }) : [];
  // P9-T04 (06 §3.2): Full slots in this booking's city, leaving the booking itself out.
  const full = rescheduleDays.length
    ? await fullSlotsByCity(session.actor, { cities: [a.city], categoryId: booking.category.id, dates: rescheduleDays.map((d) => d.date), slots: enabled, ignoreBookingId: booking.id })
    : {};
  const reschedule = canReschedule(booking.status)
    ? {
        // A plan visit can't move past the plan's last day (06 §18.3).
        days: daysUpTo(markFull(rescheduleDays, full[a.city.toLowerCase()]), booking.customerPlanId ? booking.planEndsOn : null),
        date: booking.scheduledDate,
        slot: booking.timeSlot,
      }
    : null;
  const due = !scrap && (booking.status === "in_repair" || (booking.status === "completed" && booking.paymentStatus === "unpaid"));
  // Pay online (P7-T02): a completed, unpaid booking while Razorpay keys are set.
  // Not for less than Razorpay takes, e.g. a coupon that covers the whole bill (P9-T01): the partner records ₹0.
  const payOnline = due && booking.status === "completed" && booking.totalDuePaise >= MIN_ORDER_PAISE && getPaymentsProvider() !== null;
  // A cancelled booking's late-cancel fee (P7-T08, 06 §7): paid online here, or carried to the next booking.
  const feeOwed = booking.status === "cancelled" && booking.paymentStatus === "unpaid" && booking.cancellationFeePaise > 0;
  const feePayOnline = feeOwed && feePayableOnline(booking, carryToNext) && getPaymentsProvider() !== null;
  const feeText = formatINR(booking.cancellationFeePaise, locale);
  const pushKey = isFinal(booking.status) ? null : vapidPublicKey();
  const address = `${a.line1}, ${a.area}, ${a.city} ${a.pincode}`;
  // P9-T11 (06 §19.2): "Chat with Raju".
  const techName = firstName(booking.mechanic?.fullName ?? null) ?? t.chat.technician;
  const snapshot = snapshotOf(booking, { address, mechanicName: booking.mechanic?.fullName ?? null, mechanicPhone: booking.mechanicPhone ?? null });

  // Keep the two lg columns about the same height (03 §5, no big empty block under the shorter one)
  // while phones keep one column in the old order: timeline, details, actions, help last.
  // - Nothing big on the left (no live tracking, estimate, offer or receipt): from lg "Need help?" sits
  //   under the timeline on the left. Phones show it after the actions: two copies, one per breakpoint
  //   (the hidden one is display:none, so it isn't read or focused).
  // - A finished job whose estimate and receipt fill the left: from lg the timeline moves to the right
  //   under the summary by grid placement (the left column spans all three rows); in the DOM it stays
  //   between the left column and the summary, so phones read it there.
  const leftHeavy = Boolean(live || booking.estimate || booking.scrapOffer || booking.payment);
  const timelineRight = leftHeavy && isFinal(booking.status);
  const helpLeft = !leftHeavy;
  const timeline = <BookingTimeline items={buildTimeline(booking, booking.events)} locale={locale} t={tb} slotLabels={t.slots} />;
  const helpCard = (titleId: string) => (
    <section aria-labelledby={titleId} className="flex items-start gap-3 rounded-(--radius-lg) bg-navy-50 p-4">
      <LifeBuoy aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
      <div className="space-y-1">
        <h2 id={titleId} className="font-semibold">
          {tb.helpTitle}
        </h2>
        <p className="text-sm text-ink-muted">{tb.helpBody}</p>
        <HelpSheet {...help} className="mt-1" />
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      {live ? null : <BookingStatusWatcher id={booking.id} status={booking.status} updatedAt={booking.updatedAt.toISOString()} />}
      <Link
        href={`/${locale}/app/bookings`}
        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.book.myBookings}
      </Link>

      {query.booked === "1" ? (
        <div className="space-y-2">
          <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            {t.book.booked}
          </p>
          {query.photos === "failed" ? <FormMessage tone="error">{t.book.bookedPhotosFailed}</FormMessage> : null}
        </div>
      ) : null}

      <header className="flex items-center gap-3">
        <ServiceIcon icon={booking.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">{name}</h1>
          <p className="text-sm text-ink-muted">
            {t.book.detailCode}: <span className="font-semibold text-ink tabular-nums">{booking.code}</span>
          </p>
        </div>
        <span data-testid="booking-status">
          <StatusChip status={booking.status} label={statusLabel} />
        </span>
      </header>

      {/* Phones: one column in this order. From lg: the job's progress on the left, the booking's facts and actions on the right (timeline and help placed to balance them, above). */}
      <div
        className={cn(
          "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-x-6",
          timelineRight && "lg:grid-rows-[auto_auto_1fr]",
        )}
      >
        {/* flex + gap, not space-y: the display:none help copy at the end leaves no gap on phones. */}
        <div className={cn("flex min-w-0 flex-col gap-5", timelineRight && "lg:col-start-1 lg:row-span-3 lg:row-start-1")}>
          {query.revisit === "1" ? (
            <div className="space-y-2">
              <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700">
                <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                {t.revisit.sent}
              </p>
              {query.photos === "failed" ? <FormMessage tone="error">{t.book.bookedPhotosFailed}</FormMessage> : null}
            </div>
          ) : null}
          <RevisitCard
            bookingId={booking.id}
            info={revisit}
            rejectedReason={rejectedReason}
            statusLabels={t.status}
            locale={locale}
            t={t.revisit}
          />

          {query.rated === "1" ? (
            <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
              {t.reviews.thanks}
            </p>
          ) : null}
          {review ? (
            <section aria-labelledby="booking-rating" className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="booking-rating">
              <h2 id="booking-rating" className="text-sm font-semibold">
                {t.reviews.yours}
              </h2>
              <ReviewSummary rating={review.rating} tags={review.tags} comment={review.comment} t={t.reviews} />
              {review.isHidden ? <p className="text-xs text-ink-muted">{t.reviews.hiddenNote}</p> : null}
            </section>
          ) : canRate ? (
            <section aria-labelledby="rate-title" className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) bg-orange-50 p-4" data-testid="rate-card">
              <Star aria-hidden="true" className="size-6 shrink-0 fill-orange-500 text-orange-500" />
              <div className="min-w-0 flex-1">
                <h2 id="rate-title" className="font-semibold">
                  {t.reviews.rateTechnician}
                </h2>
                <p className="text-sm text-ink-muted">{t.reviews.rateTechnicianBody}</p>
              </div>
              <Link href={`/${locale}/app/bookings/${booking.id}/review`} className={buttonVariants({ variant: "cta", size: "sm" })}>
                {t.reviews.rateNow}
              </Link>
            </section>
          ) : null}

          {query.reported === "1" ? (
            <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 font-semibold text-green-700">
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
              {t.complaints.received}
            </p>
          ) : null}
          {complaint ? (
            <ComplaintCard complaint={complaint} locale={locale} t={t.complaints} />
          ) : canReport ? (
            <section aria-labelledby="report-title" className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="report-card">
              <MessageSquareWarning aria-hidden="true" className="size-6 shrink-0 text-navy-700" />
              <div className="min-w-0 flex-1">
                <h2 id="report-title" className="font-semibold">
                  {t.complaints.reportLink}
                </h2>
                <p className="text-sm text-ink-muted">{t.complaints.reportHint}</p>
              </div>
              <Link href={`/${locale}/app/bookings/${booking.id}/report`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {t.complaints.reportLink}
              </Link>
            </section>
          ) : null}

          {/* On the way / arrived: ETA, staleness, the arrival banner (07 §4); remounted per status. The map joins with the maps layer. */}
          {live ? (
            <JourneyLive
              key={booking.status}
              bookingId={booking.id}
              initial={live}
              home={booking.home}
              journeyStartedAt={booking.journeyStartedAt?.toISOString() ?? null}
              phone={booking.mechanicPhone}
              startCode={booking.startOtp}
              locale={locale}
              t={tb.live}
            />
          ) : null}

          {/* No "finding a technician" while a re-visit waits for staff (P8-T13): nothing is dispatched yet. */}
          {(!isFinal(booking.status) && !revisit.waiting) || booking.mechanic ? (
            <MechanicCard
              mechanic={booking.mechanic}
              phone={booking.mechanicPhone}
              locale={locale}
              t={tb}
              findingLabel={t.book.detailFinding}
              chat={
                chat ? (
                  <ChatButton
                    bookingId={booking.id}
                    title={fmt(t.chat.title, { name: techName })}
                    label={fmt(t.chat.open, { name: techName })}
                    unread={chat.unread}
                    startOpen={query.chat === "1"}
                    audience="customer"
                    peer={booking.mechanic ? { name: techName, assignedAt: booking.assignedAt?.getTime() ?? null } : null}
                    locale={locale}
                    t={t.chat}
                    te={t.errors}
                    className="w-full"
                  />
                ) : null
              }
            />
          ) : null}

          {/* Only returned while assigned / on the way / arrived and unused (06 §5); kept on the phone for the offline page (06 §9). */}
          {booking.startOtp ? <OtpDisplay code={booking.startOtp} title={tb.otpTitle} help={tb.otpHelp} /> : null}
          <StartCodeMemory bookingId={booking.id} bookingCode={booking.code} service={name} code={booking.startOtp} />
          <RememberBookings owner={session.actor.userId} bookings={[snapshot]} />

          {booking.estimate ? (
            <div className="space-y-3">
              <EstimateCard
                estimate={booking.estimate}
                inspectionFeePaise={booking.inspectionFeePaise}
                coupon={booking.coupon}
                plan={planReceipt !== null}
                locale={locale}
                t={t.estimate}
              />
              {booking.status === "estimate_sent" && booking.estimate.status === "pending" ? (
                <EstimateResponse
                  estimateId={booking.estimate.id}
                  fee={formatINR(booking.inspectionFeePaise, locale)}
                  t={planReceipt ? { ...tb.estimate, rejectBody: tb.estimate.planRejectBody } : tb.estimate}
                  te={t.errors}
                />
              ) : null}
            </div>
          ) : null}

          {booking.scrapOffer ? (
            <div className="space-y-3">
              <ScrapOfferCard offer={booking.scrapOffer} code={booking.code} locale={locale} t={t.scrap} />
              {booking.status === "estimate_sent" && booking.scrapOffer.status === "pending" ? (
                <ScrapOfferResponse offerId={booking.scrapOffer.id} t={t.scrap} te={t.errors} />
              ) : null}
            </div>
          ) : null}

          {payOnline ? (
            <PayOnline bookingId={booking.id} amount={formatINR(booking.totalDuePaise, locale)} t={tb.payment} te={t.errors} />
          ) : due ? (
            <p className="rounded-md bg-navy-50 p-3 text-sm" data-testid="payment-due">
              {fmt(tb.payment.due, { amount: formatINR(booking.totalDuePaise, locale) })}
            </p>
          ) : null}
          {booking.payment ? (
            <PaymentReceipt
              payment={booking.payment}
              code={booking.code}
              inspectionFeePaise={booking.inspectionFeePaise}
              approvedEstimatePaise={booking.approvedEstimatePaise}
              cancellationFeePaise={booking.cancellationFeePaise}
              cancelled={booking.status === "cancelled"}
              discount={booking.discountPaise > 0 && booking.coupon ? { code: booking.coupon.code, paise: booking.discountPaise } : null}
              plan={planReceipt}
              refunds={booking.refunds}
              bookingId={booking.id}
              invoiceNumber={booking.invoiceNumber}
              locale={locale}
              t={tb.payment}
              ti={t.invoice}
            />
          ) : null}

          {booking.status === "cancelled" && booking.cancellationFeePaise > 0 && booking.feeCarriedTo ? (
            <p className="rounded-md bg-navy-50 p-3 text-sm" data-testid="late-fee">
              <Link href={`/${locale}/app/bookings/${booking.feeCarriedTo.id}`} className="font-medium text-navy-700 hover:underline">
                {fmt(tb.payment.feeCarried, { fee: feeText, code: booking.feeCarriedTo.code })}
              </Link>
            </p>
          ) : feeOwed ? (
            <div className="space-y-3" data-testid="late-fee">
              <p className="rounded-md bg-orange-50 p-3 text-sm font-medium text-orange-700">
                {fmt(feePayOnline ? tb.payment.feeOnline : carryToNext ? tb.payment.feeNext : tb.cancelledFee, { fee: feeText })}
              </p>
              {feePayOnline ? <PayOnline bookingId={booking.id} amount={feeText} hint={tb.payment.feeHint} t={tb.payment} te={t.errors} /> : null}
            </div>
          ) : null}

          {timelineRight ? null : timeline}
          {helpLeft ? <div className="hidden lg:block">{helpCard("help-title-lg")}</div> : null}
        </div>

        {timelineRight ? <div className="min-w-0 lg:col-start-2 lg:row-start-2">{timeline}</div> : null}

        <div className={cn("min-w-0 space-y-5", timelineRight && "lg:contents lg:space-y-0")}>
          <dl className={cn("space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm", timelineRight && "lg:col-start-2 lg:row-start-1")}>
            {/* The icon sits inside the <dt>: a <dl> group may hold only <dt> and <dd> (axe). */}
            <div className="pl-6">
              <dt className="relative text-ink-muted">
                <CalendarClock aria-hidden="true" className="absolute top-0.5 -left-6 size-4 text-navy-700" />
                {t.book.summaryWhen}
              </dt>
              <dd className="font-medium" data-testid="booking-when">
                {formatDayIST(booking.scheduledDate, locale)} · {t.slots[booking.timeSlot]}
              </dd>
            </div>
            <div className="pl-6">
              <dt className="relative text-ink-muted">
                <MapPin aria-hidden="true" className="absolute top-0.5 -left-6 size-4 text-navy-700" />
                {t.book.summaryAddress}
              </dt>
              <dd className="font-medium">{address}</dd>
              {/* P4-T09: the pin on a small map before the visit, so a wrong pin is noticed (05 §4). */}
              {booking.home && !isFinal(booking.status) && mapsEnabled() ? (
                <dd className="mt-2">
                  <StaticMap pin={booking.home} alt={t.map.previewAlt} failed={t.map.previewFailed} />
                </dd>
              ) : null}
            </div>
            <div>
              <dt className="text-ink-muted">{t.book.summaryProblem}</dt>
              <dd className="font-medium">{[...booking.issueTags, booking.issueNote].filter(Boolean).join(" · ") || "—"}</dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-border pt-3">
              <dt className="font-semibold">{scrap ? t.scrap.pickupCharge : t.book.detailFee}</dt>
              <dd className="text-right text-base font-bold">
                {scrap ? t.scrap.freePickup : formatINR(booking.inspectionFeePaise, locale)}
                {planReceipt ? (
                  <Link
                    href={`/${locale}/app/plans/${booking.customerPlanId}`}
                    className="block text-sm font-semibold text-green-700 hover:underline"
                    data-testid="plan-line"
                  >
                    {fmt(t.book.planDetail, { receipt: planReceipt })}
                  </Link>
                ) : null}
              </dd>
            </div>
            {booking.status !== "cancelled" && booking.cancellationFeePaise > 0 ? (
              // A late-cancel fee carried over from an earlier booking (P7-T08, 06 §7).
              <div className="flex items-baseline justify-between" data-testid="carried-fee-line">
                <dt className="text-ink-muted">{tb.payment.lateCancelFee}</dt>
                <dd className="font-semibold tabular-nums">{feeText}</dd>
              </div>
            ) : null}
            {booking.status !== "cancelled" && booking.discountPaise > 0 && booking.coupon ? (
              // The coupon's discount on the bill so far (P9-T01, 06 §17.1).
              <div className="flex items-baseline justify-between text-green-700" data-testid="discount-line">
                <dt>{fmt(t.coupon.discountRow, { code: booking.coupon.code })}</dt>
                <dd className="font-semibold tabular-nums">−{formatINR(booking.discountPaise, locale)}</dd>
              </div>
            ) : null}
          </dl>

          <div className={cn("min-w-0 space-y-5", timelineRight && "lg:col-start-2 lg:row-start-3")}>
            {booking.photos.length > 0 ? (
              <section className="space-y-2">
                <h2 className="font-semibold">{t.book.detailPhotos}</h2>
                <ul className="grid grid-cols-3 gap-3">
                  {booking.photos.map((p, i) => (
                    <li key={p.id} className="aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
                      {/* Private, session-checked file route: not optimisable by next/image. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/files/${p.fileId}`}
                        alt={`${t.book.detailPhotos} ${i + 1}`}
                        loading="lazy"
                        className="size-full object-cover"
                        data-testid="booking-photo"
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <BookingActions
              bookingId={booking.id}
              cancel={cancel}
              reschedule={reschedule}
              slotLabels={t.slots}
              t={tb}
              tPicker={t.book}
              te={t.errors}
            />

            {helpLeft ? <div className="lg:hidden">{helpCard("help-title")}</div> : helpCard("help-title")}

            {/* Updates for this booking even with the app closed (P6-T02). Last: it shows only after the
                browser checks, so nothing above it moves (CLS, P8-T06). */}
            {pushKey ? <PushCard publicKey={pushKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
