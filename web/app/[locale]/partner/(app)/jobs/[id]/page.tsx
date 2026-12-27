import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ClipboardList, MapPin, Navigation, Phone, Scale, User } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { getBookingForMechanic, type MechanicBookingDetail } from "@/lib/data/bookings";
import { getPublicSettings } from "@/lib/settings/cached";
import { getSetting } from "@/lib/data/settings";
import { getOwnMechanic } from "@/lib/data/mechanics";
import { journeyOpensAt } from "@/lib/bookings/job-rules";
import { buildTimeline } from "@/lib/bookings/timeline";
import { isAppError } from "@/lib/errors";
import { formatDayIST, formatTimeIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { formatPhoneDisplay, telHref } from "@/lib/support/links";
import type { Actor } from "@/lib/auth/actor";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { buttonVariants } from "@/components/ui/button";
import { ButtonLink } from "@/components/shared/button-link";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";
import { BookingTimeline } from "@/components/booking/booking-timeline";
import { BookingStatusWatcher } from "@/components/booking/booking-status-watcher";
import { EstimateCard } from "@/components/booking/estimate-card";
import { ScrapOfferCard } from "@/components/booking/scrap-offer-card";
import { PayScrap } from "@/components/partner/pay-scrap";
import { jobDay } from "@/lib/partner/job-day";
import { JobActionBar, type JobActionStatus } from "@/components/partner/job-action-bar";
import { ReviseEstimate } from "@/components/partner/revise-estimate";
import { CollectPayment } from "@/components/partner/collect-payment";
import { getPaymentsProvider } from "@/lib/payments/provider";
import { MIN_ORDER_PAISE } from "@/lib/payments/razorpay";
import { JourneyTracker } from "@/components/partner/journey-tracker";
import { RouteCard } from "@/components/partner/route-card";
import { isLiveStatus } from "@/lib/tracking/live";
import { mapsEnabled } from "@/lib/maps";
import { directionsUrl } from "@/lib/maps/links";
import { StaticMap } from "@/components/map/static-map";
import { ChatButton } from "@/components/chat/chat-button";
import { chatBadge } from "@/lib/services/chat";
import { firstName } from "@/lib/tracking/public";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.partner.job.title };
}

async function load(actor: Actor, id: string) {
  try {
    return await getBookingForMechanic(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

const ACTION_STATUSES: readonly string[] = ["assigned", "on_the_way", "arrived"] satisfies JobActionStatus[];

/** Directions in Google Maps (05 §4): to the pin, or to the written address when there is no pin. */
function navigateHref(job: MechanicBookingDetail): string {
  const a = job.addressSnapshot;
  return directionsUrl(job.lat != null && job.lng != null ? { lat: job.lat, lng: job.lng } : [a.line1, a.area, a.city, a.pincode].join(", "));
}

/** What the bar says for the current status. */
function statusLine(job: MechanicBookingDetail, locale: Locale, j: Messages["partner"]["job"], online = false, s?: Messages["scrap"]): string {
  // A scrap pickup (P8-T18, 06 §16): weigh → offer → pay the customer; nothing to collect.
  if (s && job.serviceKind === "scrap") {
    if (job.status === "estimate_sent" && job.scrapOffer) return fmt(s.waiting, { amount: formatINR(job.scrapOffer.totalPaise, locale) });
    if (job.status === "inspecting" || job.status === "estimate_sent" || job.status === "in_repair") return s.hint[job.status];
    if (job.status === "completed") return job.scrapOffer?.paidAt ? s.statusPaid : s.statusDeclined;
  }
  switch (job.status) {
    case "inspecting":
    case "estimate_sent":
    case "in_repair":
    case "cancelled":
      return j.hint[job.status];
    case "completed":
      return fmt(job.paymentStatus === "paid" ? j.hint.paid : online ? j.hint.unpaidOnline : j.hint.unpaid, { amount: formatINR(job.totalDuePaise, locale) });
    default:
      return "";
  }
}

/**
 * Partner job detail (P3-T08–T10, FR-M-09, 08-screens §1.4): who, where, what's wrong, the
 * estimate, photos and progress, with ONE action at the bottom for the current step. Polls the status and refreshes
 * when the customer (or staff) moves the job on. On the way / arrived, it shares their live location (P5-T03).
 */
export default async function PartnerJobPage({ params, searchParams }: PageProps<"/[locale]/partner/jobs/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // session before any DB read (cacheComponents)
  const [job, { support }, chat] = await Promise.all([load(session.actor, id), getPublicSettings(), chatBadge(session.actor, id)]);
  const j = t.partner.job;
  const name = locale === "hi" ? job.category.nameHi : job.category.nameEn;
  const a = job.addressSnapshot;
  const today = todayIST();
  const opensAt = journeyOpensAt(job.scheduledDate, job.timeSlot);
  const startsLabel =
    job.scheduledDate === today
      ? fmt(j.startsAt, { time: formatTimeIST(opensAt, locale) })
      : fmt(j.startsOn, { day: formatDayIST(job.scheduledDate, locale), time: formatTimeIST(opensAt, locale) });
  const customerName = job.customer.fullName || j.customer;
  const scrap = job.serviceKind === "scrap";
  const s = t.scrap;
  const showTotal = !scrap && (job.totalDuePaise !== job.inspectionFeePaise || job.status === "completed");
  // Money to collect: after the repair, or the fee after a rejected estimate (P3-T10). Never on a scrap pickup.
  const collect = scrap ? null : job.status === "in_repair" ? "complete" : job.status === "completed" && job.paymentStatus === "unpaid" ? "record" : null;
  const payScrap = scrap && job.status === "in_repair" && job.scrapOffer?.status === "accepted" ? job.scrapOffer : null;
  const statusLabel = (scrap && s.status[job.status as keyof typeof s.status]) || t.status[job.status];
  // Online payments on (P7-T02): "Customer pays online" when completing; the unpaid line says they may pay in the app.
  // Not below Razorpay's smallest order (a coupon can leave ₹0 to collect, P9-T01).
  const online = collect !== null && job.totalDuePaise >= MIN_ORDER_PAISE && getPaymentsProvider() !== null;
  // P5-T04: on the way to a pinned address, the in-app route (Google Maps behind a note) replaces Navigate.
  const routeTo = job.status === "on_the_way" && job.lat != null && job.lng != null && !job.streetHidden ? { lat: job.lat, lng: job.lng } : null;
  // P9-T09 (06 §18.3): a plan visit with nothing to repair is finished from `inspecting`.
  const finishVisit = !scrap && job.plan !== null && job.status === "inspecting";
  const [companyUpi, ownUpi] = collect || finishVisit
    ? await Promise.all([getSetting("company_upi_id"), getOwnMechanic(session.actor).then((m) => m.upiId)])
    : ["", null];

  return (
    <div className="space-y-5">
      <BookingStatusWatcher id={job.id} status={job.status} updatedAt={job.updatedAt.toISOString()} />
      <Link href={`/${locale}/partner/jobs`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {j.back}
      </Link>

      <header className="flex flex-wrap items-start gap-3">
        <ServiceIcon icon={job.category.icon} className="size-12 shrink-0" />
        {/* min-w-40: with large text the status chip wraps below instead of squeezing the title (P3-T12). */}
        <div className="min-w-40 flex-1">
          <h1 className="text-xl font-bold">{name}</h1>
          <p className="font-medium" data-testid="job-when">
            {jobDay(job.scheduledDate, today, locale, t.partner.jobs)} · {t.slots[job.timeSlot]}
          </p>
          <p className="text-sm text-ink-muted">
            {j.code}: <span className="font-semibold text-ink tabular-nums">{job.code}</span>
          </p>
        </div>
        <span data-testid="job-status">
          <StatusChip status={job.status} label={statusLabel} />
        </span>
      </header>

      {/* Wide screens: who and where (with the map) on the left; what's wrong, the fee, estimate, photos and progress on
          the right, so both columns carry similar height (DOM order = phone order, unchanged).
          Phones: the two columns are `contents`, so everything stays one list and the action bar sticks over all of it. */}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-2 lg:gap-6">
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          {/* P8-T13 (06 §12): no inspection fee, labour free, only approved parts are charged. */}
          {job.isWarrantyRevisit ? (
            <p className="rounded-md bg-green-50 p-3 text-sm font-medium text-green-700" data-testid="job-revisit">
              {j.revisit}
            </p>
          ) : null}
          {/* P9-T09 (06 §18.3): no visit fee to collect; GharCare pays a partner the plan's visit pay (not once cancelled). */}
          {job.plan && job.status !== "cancelled" ? (
            <p className="rounded-md bg-green-50 p-3 text-sm font-medium text-green-700" data-testid="job-plan">
              {job.plan.payPaise !== null ? fmt(j.planVisitPay, { amount: formatINR(job.plan.payPaise, locale), receipt: job.plan.receiptNo }) : fmt(j.planVisit, { receipt: job.plan.receiptNo })}
            </p>
          ) : null}

          {isLiveStatus(job.status) ? <JourneyTracker bookingId={job.id} t={t.partner.journey} /> : null}
          {routeTo ? <RouteCard bookingId={job.id} home={routeTo} navigateHref={navigateHref(job)} locale={locale} t={t.partner.route} /> : null}

          <section aria-label={j.customer} className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-navy-50 text-navy-700">
              <User className="size-5" />
            </span>
            <div className="min-w-32 flex-1">
              <p className="text-xs text-ink-muted">{j.customer}</p>
              <p className="truncate font-semibold" data-testid="job-customer">
                {customerName}
              </p>
              {!job.customer.phone ? <p className="text-xs text-ink-muted">{j.phoneHidden}</p> : null}
            </div>
            {job.customer.phone ? (
              <a
                href={telHref(job.customer.phone)}
                aria-label={fmt(j.callLabel, { name: customerName })}
                title={formatPhoneDisplay(job.customer.phone)}
                className={buttonVariants({ variant: "success", size: "sm" })}
                data-testid="call-customer"
              >
                <Phone aria-hidden="true" />
                {j.call}
              </a>
            ) : null}
            {/* P9-T11 (06 §19.2): the booking's chat, while the technician may read it. */}
            {chat ? (
              <ChatButton
                bookingId={job.id}
                title={t.chat.titleCustomer}
                label={t.chat.openCustomer}
                unread={chat.unread}
                startOpen={query.chat === "1"}
                audience="technician"
                peer={{ name: firstName(job.customer.fullName) ?? t.chat.customer, assignedAt: null }}
                locale={locale}
                t={t.chat}
                te={t.errors}
                className="w-full sm:w-auto"
              />
            ) : null}
          </section>

          <section aria-labelledby="job-address" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <div className="flex gap-2">
              <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
              <div className="min-w-0 text-sm">
                <h2 id="job-address" className="text-xs font-normal text-ink-muted">
                  {j.address}
                </h2>
                <p className="font-medium" data-testid="job-address-text">
                  {[a.line1, a.area].filter(Boolean).join(", ")}, {a.city} {a.pincode}
                </p>
                {a.landmark ? <p className="text-ink-muted">{fmt(j.landmark, { landmark: a.landmark })}</p> : null}
                {job.streetHidden ? (
                  <p className="text-ink-muted" data-testid="street-hidden">
                    {j.streetHidden}
                  </p>
                ) : null}
              </div>
            </div>
            {/* P4-T09: the pin on a small map (lat / lng are null once the street is hidden, Q19). */}
            {job.lat != null && job.lng != null && mapsEnabled() ? <StaticMap pin={{ lat: job.lat, lng: job.lng }} alt={t.map.previewAlt} failed={t.map.previewFailed} /> : null}
            {job.streetHidden || routeTo ? null : (
              <a
                href={navigateHref(job)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline", size: "sm", block: true })}
                data-testid="navigate"
              >
                <Navigation aria-hidden="true" />
                {j.navigate}
              </a>
            )}
          </section>
        </div>

        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <dl className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm">
            <div>
              <dt className="text-ink-muted">{j.problem}</dt>
              <dd className="font-medium" data-testid="job-problem">
                {[...job.issueTags, job.issueNote].filter(Boolean).join(" · ") || j.noProblem}
              </dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-border pt-3">
              <dt>{scrap ? s.pickupCharge : j.fee}</dt>
              <dd className="font-semibold tabular-nums">{scrap ? s.freeFee : job.plan ? j.planNoFee : formatINR(job.inspectionFeePaise, locale)}</dd>
            </div>
            {job.plan?.payPaise ? (
              <div className="flex items-baseline justify-between text-green-700" data-testid="job-plan-pay">
                <dt>{j.planPayRow}</dt>
                <dd className="font-semibold tabular-nums">+{formatINR(job.plan.payPaise, locale)}</dd>
              </div>
            ) : null}
            {job.status !== "cancelled" && job.discountPaise > 0 ? (
              // The customer's coupon (P9-T01, 06 §17.1): GharCare pays it, so the partner's share is unchanged.
              <div className="flex items-baseline justify-between text-green-700" data-testid="job-discount">
                <dt>{t.coupon.discountPaid}</dt>
                <dd className="font-semibold tabular-nums">−{formatINR(job.discountPaise, locale)}</dd>
              </div>
            ) : null}
            {showTotal ? (
              <div className="flex items-baseline justify-between">
                <dt className="font-semibold">{j.totalDue}</dt>
                <dd className="text-base font-bold tabular-nums" data-testid="job-total">
                  {formatINR(job.totalDuePaise, locale)}
                </dd>
              </div>
            ) : null}
          </dl>

          {job.estimate ? (
            <EstimateCard estimate={job.estimate} inspectionFeePaise={job.inspectionFeePaise} coupon={job.coupon} plan={job.plan !== null} locale={locale} t={t.estimate} />
          ) : null}
          {job.scrapOffer ? <ScrapOfferCard offer={job.scrapOffer} code={job.code} locale={locale} t={s} viewer="partner" /> : null}

          {job.photos.length > 0 ? (
            <section className="space-y-2">
              <h2 className="font-semibold">{j.photos}</h2>
              <ul className="grid grid-cols-3 gap-3">
                {job.photos.map((p, i) => (
                  <li key={p.id} className="aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
                    {/* Private, session-checked file route: not optimisable by next/image. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/files/${p.fileId}`} alt={fmt(j.photoAlt, { n: i + 1 })} loading="lazy" className="size-full object-cover" data-testid="job-photo" />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <BookingTimeline
            items={buildTimeline(job, job.events)}
            locale={locale}
            t={{ ...t.bookings, timelineTitle: j.timelineTitle, timeline: scrap ? { ...j.timeline, ...s.timeline } : j.timeline }}
            slotLabels={t.slots}
          />

          {ACTION_STATUSES.includes(job.status) ? (
            <JobActionBar
              bookingId={job.id}
              status={job.status as JobActionStatus}
              opensAt={opensAt.toISOString()}
              startOpen={new Date() >= opensAt}
              startsLabel={startsLabel}
              pin={job.lat != null && job.lng != null ? { lat: job.lat, lng: job.lng } : null}
              triesLeft={job.startCodeTriesLeft}
              support={support.phone ? { href: telHref(support.phone), label: formatPhoneDisplay(support.phone) } : null}
              locale={locale}
              t={j}
              te={t.errors}
            />
          ) : payScrap ? (
            <div className="sticky bottom-20 z-10 -mx-4 space-y-3 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border">
              <p className="text-center text-sm font-medium" data-testid="job-status-line">
                {statusLine(job, locale, j, false, s)}
              </p>
              <PayScrap bookingId={job.id} amountPaise={payScrap.totalPaise} amount={formatINR(payScrap.totalPaise, locale)} t={s} te={t.errors} />
            </div>
          ) : collect ? (
            <div className="sticky bottom-20 z-10 -mx-4 space-y-3 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border">
              <p className="text-center text-sm font-medium" data-testid="job-status-line">
                {statusLine(job, locale, j, online)}
              </p>
              <CollectPayment
                bookingId={job.id}
                mode={collect}
                amountPaise={job.totalDuePaise}
                amount={formatINR(job.totalDuePaise, locale)}
                companyUpi={companyUpi || null}
                ownUpi={ownUpi}
                inHouse={session.inHouse}
                online={online && collect === "complete"}
                t={t.partner.collect}
                te={t.errors}
              />
            </div>
          ) : job.status === "inspecting" || job.status === "estimate_sent" ? (
            <div className="sticky bottom-20 z-10 -mx-4 space-y-3 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border">
              <p className="text-center text-sm font-medium" data-testid="job-status-line">
                {statusLine(job, locale, j, false, s)}
              </p>
              {job.status === "inspecting" && scrap ? (
                <ButtonLink href={`/${locale}/partner/jobs/${job.id}/weigh`} variant="cta" size="lg" block data-testid="job-action">
                  <Scale aria-hidden="true" />
                  {s.weighButton}
                </ButtonLink>
              ) : job.status === "inspecting" ? (
                <>
                  <ButtonLink href={`/${locale}/partner/jobs/${job.id}/estimate`} variant="cta" size="lg" block data-testid="job-action">
                    <ClipboardList aria-hidden="true" />
                    {j.sendEstimate}
                  </ButtonLink>
                  {finishVisit ? (
                    <CollectPayment
                      bookingId={job.id}
                      mode="finish"
                      amountPaise={job.totalDuePaise}
                      amount={formatINR(job.totalDuePaise, locale)}
                      companyUpi={companyUpi || null}
                      ownUpi={ownUpi}
                      inHouse={session.inHouse}
                      t={t.partner.collect}
                      te={t.errors}
                    />
                  ) : null}
                </>
              ) : scrap ? (
                <ReviseEstimate bookingId={job.id} locale={locale} t={{ ...j, revise: s.revise, reviseTitle: s.reviseTitle, reviseBody: s.reviseBody }} te={t.errors} next="weigh" />
              ) : (
                <ReviseEstimate bookingId={job.id} locale={locale} t={j} te={t.errors} />
              )}
            </div>
          ) : (
            <p
              className="sticky bottom-20 z-10 -mx-4 border-t border-border bg-bg/95 px-4 py-4 text-center font-semibold backdrop-blur md:bottom-4 md:mx-0 md:rounded-(--radius-lg) md:border"
              data-testid="job-status-line"
            >
              {statusLine(job, locale, j, false, s)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
