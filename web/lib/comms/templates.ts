import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { NotificationParams } from "@/lib/db/schema/notifications";
import { noticeText, type NoticeText, type NotificationType } from "@/lib/notifications/catalog";

/*
 * Notification templates (AC-T08, 09 §6.6 "How AC-T08 builds it"): the variables a type may use,
 * the input rules and the preview. Pure; the database side is lib/data/message-templates.ts and
 * lib/services/message-templates.ts.
 */

type Texts = Messages["notifications"];
export type Draft = { titleEn: string; titleHi: string; bodyEn: string; bodyHi: string };

/** `{name}` → `name`, in order of first use. */
export function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))];
}

/** Every booking notification is filled from its booking (notifyBookingEvent in lib/services/notify.ts). */
export const BOOKING_VARIABLES = ["code", "service", "when", "slot", "area", "name", "amount"] as const;
/** The notifications that aren't about a booking: only their own values. */
const NOT_BOOKING: readonly NotificationType[] = ["set_offline", "quality_warning", "dispatch_paused", "broadcast_customer", "broadcast_partner", "plan_visit_due", "plan_ending", "plan_ended"];

/** The variables a type may use: those its built-in text uses (either language), and a booking's own. */
export function allowedVariables(type: NotificationType, en: Texts, hi: Texts): string[] {
  const own = [en[type].title, en[type].body, hi[type].title, hi[type].body].flatMap(placeholders);
  return [...new Set([...own, ...(NOT_BOOKING.includes(type) ? [] : BOOKING_VARIABLES)])];
}

/** Variables in the draft that the type can't fill. */
export function unknownVariables(input: Draft, allowed: readonly string[]): string[] {
  return [input.titleEn, input.titleHi, input.bodyEn, input.bodyHi].flatMap(placeholders).filter((v, i, all) => !allowed.includes(v) && all.indexOf(v) === i);
}

/** Every variable used by the draft (stored with the version). */
export function usedVariables(input: Draft): string[] {
  return [...new Set([input.titleEn, input.titleHi, input.bodyEn, input.bodyHi].flatMap(placeholders))];
}

/** Values for the live preview and the test push. */
export const SAMPLE_PARAMS: NotificationParams = {
  code: "GC2612-00042",
  service_en: "AC Repair",
  service_hi: "एसी रिपेयर",
  date: "2026-12-12",
  slot: "12_15",
  area: "Vishnupur",
  name: "Suresh Paswan",
  amountPaise: 125000,
  distance: "1.2 km",
  minutes: 14,
  attempts: 5,
  seconds: 90,
  reason: "Please reach customers within the time slot.",
  until_en: "13 Dec, 4:00 pm",
  until_hi: "13 दिस॰, 4:00 pm",
  // Care plan reminders (P9-T10)
  plan_en: "AC Care",
  plan_hi: "एसी केयर",
  left: 1,
  visits: 2,
  ends_en: "24 Dec 2027",
  ends_hi: "24 दिस॰ 2027",
};

/** The draft as the reader would see it in `locale`, filled with the sample values. */
export function previewText(type: NotificationType, draft: Draft, locale: Locale, m: { notifications: Texts; slots: Messages["slots"] }): NoticeText {
  const own = locale === "hi" ? { title: draft.titleHi, body: draft.bodyHi } : { title: draft.titleEn, body: draft.bodyEn };
  return noticeText(type, SAMPLE_PARAMS, locale, m, { [locale]: own });
}
