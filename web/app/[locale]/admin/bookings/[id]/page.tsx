import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban, ExternalLink, FileDown, MessageSquareWarning, Phone, RotateCcw, ShieldCheck } from "lucide-react";
import { planVisitReturns } from "@/lib/plans/purchase";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { getBookingForAdmin, listAssignableMechanics, type AssignableMechanic } from "@/lib/data/bookings";
import { chatSummary } from "@/lib/data/chat";
import { chatBlocksForStaff } from "@/lib/data/chat-blocks";
import { complaintForBooking } from "@/lib/data/complaints";
import { revisitLinksForAdmin } from "@/lib/data/warranty";
import { awaitingReview } from "@/lib/bookings/warranty";
import { RevisitReview } from "@/components/admin/revisit-review";
import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import type { BookingEvent } from "@/lib/db/schema";
import { canCancel } from "@/lib/bookings/state";
import { isAppError } from "@/lib/errors";
import { formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { StatusChip } from "@/components/shared/status-chip";
import { scrapQty } from "@/components/booking/scrap-offer-card";
import type { ScrapOffer } from "@/lib/db/schema";
import { AdminBookingActions } from "@/components/admin/admin-booking-actions";
import { BookingChat } from "@/components/admin/booking-chat";
import { BookingStatusWatcher } from "@/components/booking/booking-status-watcher";
import { BookingSms } from "@/components/admin/booking-sms";
import { RefundForm, WaiveFee } from "@/components/admin/refund-actions";
import { startRefundAction, waiveFeeAction } from "@/lib/actions/admin-refunds";
import type { AdminPayment } from "@/lib/data/refunds";
import { smsReady } from "@/lib/sms/config";
import { isSmsTemplate, resendableTemplates, SMS_TEMPLATES } from "@/lib/sms/templates";
import { isPartnerWhatsAppTemplate, isWhatsAppTemplate } from "@/lib/sms/whatsapp-updates";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.bk.title} · ${t.admin.title}` };
}

type Payload = {
  text?: string;
  reason?: string | null;
  overrideReason?: string | null;
  mechanicId?: string;
  to?: { date?: string; slot?: string };
  feePaise?: number;
  template?: string;
  amountPaise?: number;
  toCode?: string;
  revisitCode?: string;
  parentCode?: string;
  /** P9-T09: `created` with a plan (its receipt), `cancelled` giving the visit back, `completed` by Finish visit. */
  plan?: string;
  planVisitReturned?: boolean;
  planVisit?: boolean;
};

/** Events about money that carry an amount (P7-T08). */
const AMOUNT_EVENTS = new Set(["refunded", "refund_started", "refund_failed", "fee_waived", "fee_carried"]);

/** One line of extra detail per event: who got assigned, why, the note text… */
function eventDetail(e: BookingEvent, names: Record<string, string | null>, t: Messages, locale: Locale): string[] {
  const p = (e.payload ?? {}) as Payload;
  const b = t.admin.bk;
  const out: string[] = [];
  if ((e.event === "assigned" || e.event === "reassigned") && p.mechanicId) out.push(fmt(b.assignedTo, { name: names[p.mechanicId] ?? "—" }));
  if (e.event === "rescheduled" && p.to?.date && p.to.slot) {
    out.push(fmt(b.movedTo, { when: `${formatDayIST(p.to.date, locale)} · ${t.slots[p.to.slot as TimeSlot] ?? p.to.slot}` }));
  }
  if (p.overrideReason) out.push(fmt(b.override, { reason: p.overrideReason }));
  if (p.reason) out.push(fmt(b.reason, { reason: p.reason }));
  if (e.event === "cancelled" && p.feePaise) out.push(`${b.cancellationFee}: ${formatINR(p.feePaise, locale)}`);
  if ((e.event === "sms_sent" || e.event === "whatsapp_sent") && p.template && isSmsTemplate(p.template)) out.push(t.admin.sms.templates[p.template]);
  if (e.event === "whatsapp_sent" && p.template && isWhatsAppTemplate(p.template) && isPartnerWhatsAppTemplate(p.template)) out.push(t.admin.sms.whatsappTemplates[p.template]);
  if (AMOUNT_EVENTS.has(e.event) && typeof p.amountPaise === "number") out.push(fmt(b.pay.eventAmount, { amount: formatINR(p.amountPaise, locale) }));
  if (e.event === "fee_carried" && p.toCode) out.push(fmt(b.pay.eventTo, { code: p.toCode }));
  // Warranty re-visits (P8-T13): which booking it is about.
  if (e.event === "revisit_requested" && p.revisitCode) out.push(p.revisitCode);
  if (e.event === "revisit_requested" && p.parentCode) out.push(fmt(t.admin.rv.ofBooking, { code: p.parentCode }));
  // Plan visits (P9-T09, 06 §18.3).
  if (e.event === "created" && p.plan) out.push(fmt(b.planEvent, { receipt: p.plan }));
  if (e.event === "cancelled" && p.planVisitReturned) out.push(b.planReturned);
  if (e.event === "completed" && p.planVisit) out.push(b.planFinished);
  return out;
}

/** Staff booking detail (P2-T10, 09 §6.1 Overview): full timeline incl. internal events, parties, actions. */
export default async function AdminBookingDetailPage({ params }: PageProps<"/[locale]/admin/bookings/[id]">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.view", locale);
  let booking;
  try {
    booking = await getBookingForAdmin(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const status: BookingStatus = booking.status;
  // The dispatch desk (assign, notes, SMS) and cancelling, by staff role and city (AC-T01).
  const desk = hasPermission(session.actor, "booking.assign", booking.city);
  // A warranty re-visit waiting for staff is approved or rejected first (P8-T13, 06 §12).
  const waiting = booking.isWarrantyRevisit && status === "pending" && awaitingReview(booking);
  const can = {
    assign: desk && !waiting && (status === "pending" || status === "assigned"),
    unassign: desk && status === "assigned",
    cancel: canCancel(status, "admin") && hasPermission(session.actor, "booking.cancel", booking.city),
  };
  const [mechanics, complaint, revisits, chat, blocks]: [
    AssignableMechanic[],
    Awaited<ReturnType<typeof complaintForBooking>>,
    Awaited<ReturnType<typeof revisitLinksForAdmin>>,
    Awaited<ReturnType<typeof chatSummary>>,
    Awaited<ReturnType<typeof chatBlocksForStaff>>,
  ] = await Promise.all([
    can.assign ? listAssignableMechanics(session.actor, id) : [],
    complaintForBooking(session.actor, id),
    revisitLinksForAdmin(session.actor, booking),
    chatSummary(session.actor, booking),
    chatBlocksForStaff(session.actor, booking),
  ]);
  const rv = t.admin.rv;
  const b = t.admin.bk;
  const d = t.admin.dash;
  const a = booking.addressSnapshot;
  const name = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const eventLabel = (e: BookingEvent) =>
    e.event in d.events && e.event !== "status" && e.event !== "other"
      ? d.events[e.event as keyof typeof d.events]
      : e.toStatus
        ? fmt(d.events.status, { status: t.status[e.toStatus] })
        : d.events.other;
  const actorLabel = (e: BookingEvent) => (e.actorId && booking.names[e.actorId]) || d.actors[e.actorType];

  return (
    <div className="space-y-5">
      <BookingStatusWatcher id={booking.id} status={booking.status} updatedAt={booking.updatedAt.toISOString()} />
      <Link href={`/${locale}/admin/bookings`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {b.back}
      </Link>

      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold tabular-nums">{booking.code}</h1>
        <span data-testid="admin-booking-status">
          <StatusChip status={status} label={t.status[status]} />
        </span>
        <span className="text-sm text-ink-muted">
          {name} · {b.sources[booking.source]} · {formatDateTimeIST(booking.createdAt, locale)}
        </span>
        {booking.isWarrantyRevisit ? (
          <span className="inline-flex min-h-6 items-center gap-1 rounded-full bg-green-50 px-3 text-sm font-semibold text-green-700" data-testid="admin-revisit-badge">
            <RotateCcw aria-hidden="true" className="size-4" />
            {rv.badge}
          </span>
        ) : null}
        {booking.plan ? (
          <Link
            href={`/${locale}/admin/customers/${booking.customer.id}?tab=plans`}
            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-green-50 px-3 text-sm font-semibold text-green-700 hover:underline"
            data-testid="admin-plan-badge"
          >
            <ShieldCheck aria-hidden="true" className="size-4" />
            {fmt(b.planBadge, { receipt: booking.plan.receiptNo })}
          </Link>
        ) : null}
        {complaint ? (
          <Link
            href={`/${locale}/admin/complaints/${complaint.id}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-red-50 px-3 text-sm font-semibold text-red-600 hover:underline"
            data-testid="admin-booking-complaint"
          >
            <MessageSquareWarning aria-hidden="true" className="size-4" />
            {fmt(t.admin.cp.bookingComplaint, { status: t.admin.cp.statuses[complaint.status] })}
          </Link>
        ) : null}
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          {/* Who, when, where, the problem and the money first, as one two-column card; payments under it.
              The side column holds the revisit links, the desk (actions, SMS) and the timeline, so both columns end near the same height. */}
          <dl className="grid grid-cols-1 gap-4 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-ink-muted">{b.mechanicTitle}</dt>
              <dd className="font-semibold" data-testid="admin-booking-mechanic">
                {booking.mechanic ? (booking.mechanic.fullName ?? "—") : <span className="font-normal text-ink-muted">{b.noMechanic}</span>}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">{b.customerTitle}</dt>
              <dd className="font-semibold">{booking.customer.fullName ?? "—"}</dd>
              <dd>
                <a href={`tel:${booking.customer.phone}`} className="inline-flex items-center gap-1 font-medium text-navy-700 hover:underline">
                  <Phone aria-hidden="true" className="size-3.5" />
                  {booking.customer.phone} · {b.call}
                </a>
              </dd>
            </div>
            {blocks.length > 0 ? (
              // P9-T14 (06 §19.6): this customer and this technician are kept apart.
              <div className="space-y-1 sm:col-span-2" data-testid="admin-chat-block">
                <dt className="text-ink-muted">{b.chatBlocked}</dt>
                {blocks.map((x) => (
                  <dd key={x.id} className="flex items-start gap-1.5 font-medium">
                    <Ban aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
                    <span className="min-w-0">
                      {fmt(x.by === "customer" ? b.chatBlockedByCustomer : b.chatBlockedByTechnician, { name: x.technician ?? "—", time: formatDateTimeIST(x.at, locale) })}
                      {x.bookingCode ? ` · ${fmt(b.chatBlockedIn, { code: x.bookingCode })}` : null}
                    </span>
                  </dd>
                ))}
                <dd className="text-ink-muted">{b.chatBlockedHint}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-ink-muted">{b.whenTitle}</dt>
              <dd className="font-medium">
                {formatDayIST(booking.scheduledDate, locale)} · {t.slots[booking.timeSlot]}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">{b.addressTitle}</dt>
              <dd className="font-medium">
                {[a.line1, a.landmark, a.area, `${a.city} ${a.pincode}`].filter(Boolean).join(", ")}
              </dd>
              {booking.lat != null && booking.lng != null ? (
                <dd>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${booking.lat},${booking.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-navy-700 hover:underline"
                  >
                    {b.openMap}
                    <ExternalLink aria-hidden="true" className="size-3.5" />
                  </a>
                </dd>
              ) : null}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <dt className="text-ink-muted">{b.issueTitle}</dt>
              <dd className="font-medium">{[...booking.issueTags, booking.issueNote].filter(Boolean).join(" · ") || "—"}</dd>
              {booking.photos.length > 0 ? (
                <dd>
                  <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6">
                    {booking.photos.map((p, i) => (
                      <li key={p.id} className="aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
                        <a href={`/api/files/${p.fileId}`} target="_blank" rel="noreferrer">
                          {/* Private, session-checked file route. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/files/${p.fileId}`} alt={`${b.photosTitle} ${i + 1}`} loading="lazy" className="size-full object-cover" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </dd>
              ) : booking.events.some((e) => e.event === "photos_added") ? (
                // Nothing but the 90-day clean-up takes them away (P8-T19).
                <dd className="text-ink-muted" data-testid="photos-deleted">
                  {b.photosDeleted}
                </dd>
              ) : null}
            </div>
            <div className={cn("space-y-1 border-t border-border pt-3", !booking.invoice && "sm:col-span-2")}>
              <dt className="text-ink-muted">{b.amountsTitle}</dt>
              <dd className="flex justify-between">
                <span>{b.fee}</span>
                <span className="tabular-nums">{formatINR(booking.inspectionFeePaise, locale)}</span>
              </dd>
              {booking.plan ? (
                <dd className="text-green-700" data-testid="admin-plan-line">
                  {fmt(b.planLine, {
                    name: locale === "hi" ? booking.plan.nameHi : booking.plan.nameEn,
                    receipt: booking.plan.receiptNo,
                    pay: formatINR(booking.plan.technicianPayPaise, locale),
                  })}
                </dd>
              ) : null}
              {booking.cancellationFeePaise > 0 ? (
                <dd className="flex justify-between">
                  <span>{b.cancellationFee}</span>
                  <span className="tabular-nums">{formatINR(booking.cancellationFeePaise, locale)}</span>
                </dd>
              ) : null}
              {booking.discountPaise > 0 && booking.coupon ? (
                <dd className="flex justify-between text-green-700" data-testid="admin-discount">
                  <span>{fmt(t.coupon.discountRow, { code: booking.coupon.code })}</span>
                  <span className="tabular-nums">−{formatINR(booking.discountPaise, locale)}</span>
                </dd>
              ) : null}
              <dd className="flex justify-between font-semibold">
                <span>{b.totalDue}</span>
                <span className="tabular-nums">{formatINR(booking.totalDuePaise, locale)}</span>
              </dd>
            </div>
            {booking.invoice ? (
              <div className="space-y-1 border-t border-border pt-3" data-testid="admin-invoice">
                <dt className="text-ink-muted">{t.invoice.title}</dt>
                {booking.invoice.number ? <dd className="font-semibold tabular-nums">{booking.invoice.number}</dd> : null}
                <dd className="flex flex-wrap gap-x-4 gap-y-1">
                  {(["en", "hi"] as const).map((lang) => (
                    <a
                      key={lang}
                      href={`/api/bookings/${booking.id}/invoice?lang=${lang}`}
                      target="_blank"
                      rel="noopener"
                      lang={lang}
                      className="inline-flex items-center gap-1 font-medium text-navy-700 hover:underline"
                    >
                      <FileDown aria-hidden="true" className="size-3.5" />
                      {lang === "en" ? t.invoice.adminPdfEn : t.invoice.adminPdfHi}
                    </a>
                  ))}
                </dd>
              </div>
            ) : null}
            {booking.flags.length > 0 ? (
              <div className="sm:col-span-2">
                <dt className="text-ink-muted">{b.flags}</dt>
                <dd className="flex flex-wrap gap-1">
                  {booking.flags.map((f) => (
                    <span key={f} className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700">
                      {f}
                    </span>
                  ))}
                </dd>
              </div>
            ) : null}
          </dl>

          {booking.payments ? (
            <PaymentsCard
              booking={booking}
              payments={booking.payments}
              canRefund={hasPermission(session.actor, "payment.refund", booking.city)}
              t={t}
              locale={locale}
            />
          ) : null}

          {booking.scrapOffers.length > 0 ? <AdminScrapOffers offers={booking.scrapOffers} locale={locale} t={t.scrap} ta={t.admin.scrap} /> : null}

          {chat ? (
            <BookingChat
              bookingId={booking.id}
              summary={chat}
              canModerate={hasPermission(session.actor, "chat.moderate", booking.city)}
              locale={locale}
              t={t.admin.chat}
              words={{ list: t.chat.list, today: t.chat.today, yesterday: t.chat.yesterday, reasons: t.chat.report.reasons }}
              te={t.errors}
            />
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          {revisits.parent ? (
            <section aria-labelledby="admin-revisit" className="space-y-3 rounded-(--radius-lg) border-2 border-green-700 bg-surface p-4 text-sm" data-testid="admin-revisit">
              <h2 id="admin-revisit" className="font-semibold">
                {rv.panelTitle}
              </h2>
              <p>
                <Link href={`/${locale}/admin/bookings/${revisits.parent.id}`} className="font-medium text-navy-700 hover:underline">
                  {fmt(rv.panelBody, { code: revisits.parent.code, name: revisits.parent.technician ?? rv.noTechnician })}
                </Link>
              </p>
              {waiting ? <p className="rounded-md bg-amber-50 p-2 text-amber-800">{rv.waitingNote}</p> : null}
              {waiting && desk ? <RevisitReview bookingId={booking.id} t={rv} te={t.errors} /> : null}
            </section>
          ) : null}
          {revisits.revisits.length > 0 ? (
            <section aria-labelledby="admin-revisits" className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm" data-testid="admin-revisits-of">
              <h2 id="admin-revisits" className="font-semibold">
                {rv.revisitsTitle}
              </h2>
              <ul className="space-y-1">
                {revisits.revisits.map((r) => (
                  <li key={r.id}>
                    <Link href={`/${locale}/admin/bookings/${r.id}`} className="font-medium text-navy-700 tabular-nums hover:underline">
                      {r.code}
                    </Link>{" "}
                    · {t.status[r.status]}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {/* Every role with booking.cancel also has booking.assign (09 §2), so the desk covers both. */}
          {desk ? (
            <AdminBookingActions
              bookingId={booking.id}
              currentMechanicId={booking.mechanicId}
              mechanics={mechanics}
              can={can}
              cancelNote={booking.customerPlanId ? (planVisitReturns(booking) ? b.cancelPlanBack : b.cancelPlanKept) : null}
              t={b}
              te={t.errors}
            />
          ) : null}
          {desk ? (
            <BookingSms
              bookingId={booking.id}
              templates={resendableTemplates(status, booking.mechanicId !== null)}
              ready={SMS_TEMPLATES.filter((x) => smsReady(x))}
              t={t.admin.sms}
              te={t.errors}
            />
          ) : null}
          {/* The timeline last: on phones it comes after the actions, on wide screens it fills the side column. */}
          <section aria-labelledby="admin-timeline" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="admin-timeline" className="font-semibold">
              {b.timelineTitle}
            </h2>
            <ol className="space-y-3" data-testid="admin-timeline">
              {booking.events.map((e) => (
                <li key={e.id} className="border-l-2 border-border pl-3 text-sm" data-event={e.event}>
                  <p>
                    <span className="font-semibold">{eventLabel(e)}</span>
                    <span className="text-ink-muted"> · {fmt(b.by, { name: actorLabel(e) })}</span>
                  </p>
                  {e.event === "note" && (e.payload as Payload | null)?.text ? (
                    <p className="mt-1 rounded-md bg-amber-50 p-2 whitespace-pre-line">{(e.payload as Payload).text}</p>
                  ) : null}
                  {eventDetail(e, booking.names, t, locale).map((line) => (
                    <p key={line} className="text-ink-muted">
                      {line}
                    </p>
                  ))}
                  <p className="text-xs text-ink-muted">{formatDateTimeIST(e.createdAt, locale)}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * Payments & refunds (P7-T08, 09 §6.1 / §6.5): each payment with its refunds; for `payment.refund`
 * a Refund form on an online payment that can still be refunded, and Waive on a cancelled
 * booking's unpaid late-cancel fee.
 */
function PaymentsCard({
  booking,
  payments,
  canRefund,
  t,
  locale,
}: {
  booking: { id: string; status: BookingStatus; paymentStatus: string; cancellationFeePaise: number; feeCarriedTo: { id: string; code: string } | null };
  payments: AdminPayment[];
  canRefund: boolean;
  t: Messages;
  locale: Locale;
}) {
  const p = t.admin.bk.pay;
  const owedFee = booking.status === "cancelled" && booking.paymentStatus === "unpaid" && booking.cancellationFeePaise > 0;
  const fee = formatINR(booking.cancellationFeePaise, locale);
  return (
    <section aria-labelledby="admin-payments" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="admin-payments">
      <h2 id="admin-payments" className="font-semibold">
        {p.title}
      </h2>
      {payments.length === 0 ? <p className="text-sm text-ink-muted">{p.none}</p> : null}
      <ul className="space-y-4">
        {payments.map((pay) => (
          <li key={pay.id} className="space-y-2 border-t border-border pt-3 text-sm first:border-t-0 first:pt-0" data-testid="admin-payment" data-status={pay.status}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>
                <span className="font-semibold">{p.methods[pay.method]}</span> · {p.payees[pay.paidTo]} · {p.statuses[pay.status]}
              </span>
              <span className="font-semibold tabular-nums">{formatINR(pay.amountPaise, locale)}</span>
            </p>
            <p className="text-xs text-ink-muted">
              {formatDateTimeIST(pay.capturedAt ?? pay.createdAt, locale)}
              {pay.razorpayPaymentId ? ` · ${p.razorpayId} ${pay.razorpayPaymentId}` : ""}
            </p>
            {pay.refundedPaise > 0 ? (
              <p className="font-medium text-orange-700" data-testid="admin-payment-refunded">
                {fmt(p.refunded, { amount: formatINR(pay.refundedPaise, locale) })}
              </p>
            ) : null}
            {pay.refunds.length > 0 ? (
              <ul className="space-y-1 rounded-md bg-navy-50 p-2" aria-label={p.refundsTitle}>
                {pay.refunds.map((r) => (
                  <li key={r.id} data-testid="admin-refund" data-status={r.status}>
                    <p className="flex justify-between gap-3">
                      <span className="font-medium">{p.refundStatuses[r.status]}</span>
                      <span className="tabular-nums">{formatINR(r.amountPaise, locale)}</span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      {[r.reason, r.by ?? (r.reason === null ? p.fromDashboard : null), formatDateTimeIST(r.processedAt ?? r.createdAt, locale), r.razorpayRefundId, r.error]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
            {canRefund && pay.refundablePaise > 0 ? (
              <RefundForm paymentId={pay.id} refundablePaise={pay.refundablePaise} action={startRefundAction} locale={locale} t={p} te={t.errors} />
            ) : null}
          </li>
        ))}
      </ul>
      {booking.status === "cancelled" && booking.cancellationFeePaise > 0 ? (
        <div className="space-y-2 border-t border-border pt-3 text-sm" data-testid="admin-late-fee">
          <p>
            <span className="font-semibold">{p.feeTitle}</span> · {fee}
          </p>
          {booking.feeCarriedTo ? (
            <p>
              <Link href={`/${locale}/admin/bookings/${booking.feeCarriedTo.id}`} className="font-medium text-navy-700 hover:underline">
                {fmt(p.feeCarried, { code: booking.feeCarriedTo.code })}
              </Link>
            </p>
          ) : owedFee ? (
            <>
              <p className="text-ink-muted">{fmt(p.feeOwed, { fee })}</p>
              {canRefund ? <WaiveFee bookingId={booking.id} feeText={fee} action={waiveFeeAction} t={p} te={t.errors} /> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** A scrap pickup's weighings (P8-T18, 06 §16), newest first: lines, what the customer got and GharCare's margin. */
function AdminScrapOffers({ offers, locale, t, ta }: { offers: ScrapOffer[]; locale: Locale; t: Messages["scrap"]; ta: Messages["admin"]["scrap"] }) {
  const status = (o: ScrapOffer) =>
    o.paidAt ? t.statusPaid : o.status === "declined" && !o.respondedAt ? ta.superseded : { pending: t.statusPending, accepted: t.statusAccepted, declined: t.statusDeclined }[o.status];
  return (
    <section aria-labelledby="admin-scrap" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 text-sm" data-testid="admin-scrap">
      <h2 id="admin-scrap" className="font-semibold">
        {ta.title}
      </h2>
      <ol className="space-y-3">
        {offers.map((o) => (
          <li key={o.id} className="space-y-2 rounded-md border border-border p-3">
            <p className="flex flex-wrap justify-between gap-2 text-xs text-ink-muted">
              <span>{formatDateTimeIST(o.createdAt, locale)}</span>
              <span className="font-semibold text-ink">{status(o)}</span>
            </p>
            <ul className="divide-y divide-border">
              {o.items.map((i) => (
                <li key={i.key} className="flex justify-between gap-3 py-1">
                  <span>
                    {i[locale] || i.en} · <span className="tabular-nums">{scrapQty(i.unit, i.qty, t)}</span>
                  </span>
                  <span className="tabular-nums">
                    {formatINR(i.amount_paise, locale)} <span className="text-ink-muted">+ {formatINR(i.margin_amount_paise, locale)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <dl className="space-y-1 border-t border-border pt-2">
              <div className="flex justify-between">
                <dt>{ta.customerGot}</dt>
                <dd className="font-semibold tabular-nums">{formatINR(o.totalPaise, locale)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>{ta.margin}</dt>
                <dd className="font-semibold tabular-nums">{formatINR(o.marginPaise, locale)}</dd>
              </div>
              {o.paidAt ? (
                <div className="flex justify-between">
                  <dt>{t.paidBy}</dt>
                  <dd>
                    {o.paidMethod === "cash" ? t.cash : t.upi} · {formatDateTimeIST(o.paidAt, locale)}
                  </dd>
                </div>
              ) : null}
            </dl>
            {o.note ? <p className="text-xs text-ink-muted">{o.note}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
