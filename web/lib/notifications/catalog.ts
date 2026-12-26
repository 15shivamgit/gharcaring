import type { NotificationParams } from "@/lib/db/schema/notifications";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";

/*
 * The notification types (06 §13, P6-T03): who each is for, how urgent its push is, how long a
 * push service may keep it, the page a tap opens, and its text in the reader's language. Pure:
 * the push sender uses it now, the notification centre (P6-T04) later.
 */

export const NOTIFICATION_TYPES = [
  // customer
  "booking_created",
  "booking_assigned",
  "journey_started",
  "technician_arrived",
  "estimate_ready",
  "job_completed",
  "payment_due",
  "refund_processed",
  "booking_cancelled",
  "visit_reminder",
  "complaint_received",
  "complaint_in_progress",
  "complaint_resolved",
  "revisit_requested",
  "revisit_approved",
  "revisit_rejected",
  // scrap pickup (P8-T18, 06 §16)
  "scrap_offer",
  "scrap_paid",
  // care plans (P9-T10, 06 §18.4): cron plan-reminders, no booking
  "plan_visit_due",
  "plan_ending",
  "plan_ended",
  // in-app chat (P9-T11, 06 §19.3): a message from the technician
  "chat_message",
  // technician
  "offer_sent",
  "job_assigned",
  "job_removed",
  "job_rescheduled",
  "estimate_approved",
  "estimate_rejected",
  "payment_received",
  "job_cancelled",
  "set_offline",
  "job_reminder",
  "quality_warning",
  "dispatch_paused",
  "scrap_accepted",
  "scrap_declined",
  // in-app chat: a message from the customer
  "job_chat_message",
  // broadcasts (AC-T08): the text is the broadcast's own, in params
  "broadcast_customer",
  "broadcast_partner",
  // admins
  "booking_needs_staff",
  "otp_locked",
  "job_not_started",
  "revisit_waiting",
  // monitoring (P8-T08): a check on Integrations health turned red
  "ops_alert",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

type Spec = {
  audience: "customer" | "mechanic" | "admin";
  /** `high` wakes a sleeping phone at once. */
  urgent?: true;
  /** offer: the offer's own seconds · short: 1 h · long: 12 h. */
  ttl: "offer" | "short" | "long";
  /** A page other than the booking / job itself: the technician's home or job list, the customer's rate page. */
  page?: "home" | "jobs" | "review" | "link" | "health" | "plan" | "chat";
};

const SPECS: Record<NotificationType, Spec> = {
  booking_created: { audience: "customer", ttl: "long" },
  booking_assigned: { audience: "customer", ttl: "long" },
  journey_started: { audience: "customer", urgent: true, ttl: "short" },
  technician_arrived: { audience: "customer", urgent: true, ttl: "short" },
  estimate_ready: { audience: "customer", ttl: "long" },
  job_completed: { audience: "customer", ttl: "long", page: "review" }, // asks for a rating (P6-T07)
  payment_due: { audience: "customer", ttl: "long" }, // "Customer pays online" (P7-T02): opens the booking to pay
  refund_processed: { audience: "customer", ttl: "long" }, // a refund went back (P7-T08)
  booking_cancelled: { audience: "customer", ttl: "long" },
  visit_reminder: { audience: "customer", ttl: "short" },
  // Complaints (P8-T03, 06 §15): open the booking, which shows the complaint.
  complaint_received: { audience: "customer", ttl: "long" },
  complaint_in_progress: { audience: "customer", ttl: "long" },
  complaint_resolved: { audience: "customer", ttl: "long" },
  // Warranty re-visits (P8-T13, 06 §12): open the re-visit booking.
  revisit_requested: { audience: "customer", ttl: "long" },
  revisit_approved: { audience: "customer", ttl: "long" },
  revisit_rejected: { audience: "customer", ttl: "long" },
  // Scrap pickup (P8-T18, 06 §16): the offer to accept, then what was paid; open the booking.
  scrap_offer: { audience: "customer", ttl: "long" },
  scrap_paid: { audience: "customer", ttl: "long" },
  // Care plans (P9-T10, 06 §18.4): open the plan's receipt.
  plan_visit_due: { audience: "customer", ttl: "long", page: "plan" },
  plan_ending: { audience: "customer", ttl: "long", page: "plan" },
  plan_ended: { audience: "customer", ttl: "long", page: "plan" },
  chat_message: { audience: "customer", ttl: "short", page: "chat" },
  job_chat_message: { audience: "mechanic", ttl: "short", page: "chat" },
  scrap_accepted: { audience: "mechanic", ttl: "long" },
  scrap_declined: { audience: "mechanic", ttl: "long" },
  offer_sent: { audience: "mechanic", urgent: true, ttl: "offer", page: "home" },
  job_assigned: { audience: "mechanic", ttl: "long" },
  job_removed: { audience: "mechanic", ttl: "long", page: "jobs" }, // no longer theirs to open
  job_rescheduled: { audience: "mechanic", ttl: "long" },
  estimate_approved: { audience: "mechanic", ttl: "long" },
  estimate_rejected: { audience: "mechanic", ttl: "long" },
  payment_received: { audience: "mechanic", ttl: "long" }, // the customer paid online (P7-T02)
  job_cancelled: { audience: "mechanic", ttl: "long" },
  set_offline: { audience: "mechanic", ttl: "short", page: "home" },
  job_reminder: { audience: "mechanic", ttl: "short" },
  // Partner quality actions (AC-T06): the home screen shows the warning / the pause.
  quality_warning: { audience: "mechanic", ttl: "long", page: "home" },
  dispatch_paused: { audience: "mechanic", ttl: "long", page: "home" },
  broadcast_customer: { audience: "customer", ttl: "long", page: "link" },
  broadcast_partner: { audience: "mechanic", ttl: "long", page: "link" },
  booking_needs_staff: { audience: "admin", urgent: true, ttl: "short" },
  otp_locked: { audience: "admin", urgent: true, ttl: "short" },
  job_not_started: { audience: "admin", urgent: true, ttl: "short" },
  revisit_waiting: { audience: "admin", ttl: "long" },
  ops_alert: { audience: "admin", urgent: true, ttl: "short", page: "health" },
};

export const SHORT_TTL_S = 60 * 60;
export const LONG_TTL_S = 12 * 60 * 60;
/** An offer row without its seconds: the default `offer_timeout_seconds`. */
export const OFFER_FALLBACK_TTL_S = 90;

export function isNotificationType(value: string): value is NotificationType {
  return Object.hasOwn(SPECS, value);
}

export const titleKey = (type: NotificationType) => `notifications.${type}.title`;
export const bodyKey = (type: NotificationType) => `notifications.${type}.body`;

/** How long a push service may keep it for an offline phone, counted from the row's creation. */
export function noticeTtlSeconds(type: NotificationType, params: NotificationParams): number {
  const { ttl } = SPECS[type];
  if (ttl === "offer") return typeof params.seconds === "number" && params.seconds > 0 ? params.seconds : OFFER_FALLBACK_TTL_S;
  return ttl === "short" ? SHORT_TTL_S : LONG_TTL_S;
}

export function noticeUrgency(type: NotificationType): "high" | "normal" {
  return SPECS[type].urgent ? "high" : "normal";
}

/** Broadcasts (AC-T08) carry their own text; staff can't edit theirs as a template. */
export const BROADCAST_TYPES = ["broadcast_customer", "broadcast_partner"] as const satisfies readonly NotificationType[];
/** Chat notifications (06 §19.3) show the message itself, so they aren't templates either. */
export const CHAT_TYPES = ["chat_message", "job_chat_message"] as const satisfies readonly NotificationType[];
export function isEditableType(type: NotificationType): boolean {
  return !(BROADCAST_TYPES as readonly string[]).includes(type) && !(CHAT_TYPES as readonly string[]).includes(type);
}

export function noticeAudience(type: NotificationType): "customer" | "mechanic" | "admin" {
  return SPECS[type].audience;
}

/** A broadcast link: a path on our site (`/app/book/ac-repair`), never another site. */
export const SITE_PATH = /^\/(?!\/)[A-Za-z0-9/_\-.?=&]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page a tap opens (a path; the sender makes it absolute). A broadcast opens its link, in the reader's language. */
export function noticePath(type: NotificationType, bookingId: string | null, locale: Locale, params: NotificationParams = {}): string {
  const { audience, page } = SPECS[type];
  if (page === "link" && typeof params.link === "string" && SITE_PATH.test(params.link)) return `/${locale}${params.link}`;
  if (audience === "customer") {
    if (page === "plan") return typeof params.customerPlanId === "string" && UUID.test(params.customerPlanId) ? `/${locale}/app/plans/${params.customerPlanId}` : `/${locale}/app/plans`;
    if (!bookingId) return `/${locale}/app`;
    if (page === "chat") return `/${locale}/app/bookings/${bookingId}?chat=1`;
    return page === "review" ? `/${locale}/app/bookings/${bookingId}/review` : `/${locale}/app/bookings/${bookingId}`;
  }
  if (page === "health") return `/${locale}/admin/health`;
  if (audience === "admin") return bookingId ? `/${locale}/admin/bookings/${bookingId}` : `/${locale}/admin`;
  if (page === "jobs") return `/${locale}/partner/jobs`;
  if (page === "home" || !bookingId) return `/${locale}/partner`;
  if (page === "chat") return `/${locale}/partner/jobs/${bookingId}?chat=1`;
  return `/${locale}/partner/jobs/${bookingId}`;
}

/**
 * The push `Topic` and the on-screen `tag`: the booking (32 hex characters), so the latest message
 * about a booking replaces an older one (a chat message: `c` + the booking, so it replaces only the older
 * chat push, 06 §19.3); for a care plan its customer plan, so two plans' reminders don't
 * replace each other; else the type.
 */
export function noticeTopic(type: NotificationType, bookingId: string | null, params: NotificationParams = {}): string {
  // `c` + the booking's last 31 hex characters: a push topic holds at most 32.
  if (bookingId && SPECS[type].page === "chat") return `c${bookingId.replaceAll("-", "").slice(1)}`;
  if (bookingId) return bookingId.replaceAll("-", "");
  const plan = params.customerPlanId;
  if (SPECS[type].page === "plan" && typeof plan === "string" && UUID.test(plan)) return plan.replaceAll("-", "");
  return type;
}

export type NoticeText = { title: string; body: string };
/** A staff-edited template (AC-T08), per language; missing → the built-in text. */
export type NoticeOverride = Partial<Record<Locale, NoticeText>>;

/**
 * The text in `locale`. `{x}` takes `x_<locale>` when the params have names in both languages
 * (the service), else `x`. `{slot}` (its label), `{when}` (date + slot) and `{amount}` (paise) are
 * formatted here, and a technician without a name on file is "your technician" (a customer: "your customer").
 * A chat photo without words reads "📷 Photo" (P9-T12, 06 §19.4); a message staff hid, "Message
 * removed by GharCare" (P9-T13, 06 §19.5).
 */
export function noticeText(
  type: NotificationType,
  params: NotificationParams,
  locale: Locale,
  m: { notifications: Messages["notifications"]; slots: Messages["slots"] },
  override?: NoticeOverride,
): NoticeText {
  // A customer without a name on file, in a chat notice to the technician: "your customer".
  const values: Record<string, string | number> = { name: type === "job_chat_message" ? m.notifications.yourCustomer : m.notifications.yourTechnician };
  for (const [key, value] of Object.entries(params)) {
    const local = /^(\w+)_(en|hi)$/.exec(key);
    if (!local) values[key] = value;
    else if (local[2] === locale || !(`${local[1]}_${locale}` in params)) values[local[1]!] = value;
  }
  if (typeof params.slot === "string") {
    const slot = m.slots[params.slot as TimeSlot] ?? params.slot;
    values.slot = slot;
    if (typeof params.date === "string") values.when = `${formatDayIST(params.date, locale)}, ${slot}`;
  }
  if (typeof params.amountPaise === "number") values.amount = formatINR(params.amountPaise, locale);
  if ((CHAT_TYPES as readonly string[]).includes(type) && !values.text) values.text = params.removed ? m.notifications.chatRemoved : m.notifications.chatPhoto;
  const t = override?.[locale] ?? m.notifications[type];
  return { title: fmt(t.title, values), body: fmt(t.body, values) };
}

/** "800 m" / "2.4 km" (the same in both languages). */
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}
