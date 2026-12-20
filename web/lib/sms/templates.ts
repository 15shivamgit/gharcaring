import type { BookingSource, BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import type { NotificationType } from "@/lib/notifications/catalog";

/*
 * Status SMS (P6-T10, FR-C-26, 05 §3.1): which DLT template goes for which notification, who gets
 * an SMS instead of the push, and the template's variables. Pure, so it is fully tested;
 * lib/services/sms.ts does the database and the sending.
 */

export const SMS_TEMPLATES = ["booking_confirmed", "technician_assigned", "on_the_way", "job_completed", "revisit_approved", "partner_welcome"] as const;
export type SmsTemplate = (typeof SMS_TEMPLATES)[number];

/** Each DLT template's variables, in its approved text (shown read-only in Communication → SMS, AC-T08). */
export const SMS_TEMPLATE_VARS: Record<SmsTemplate, readonly string[]> = {
  booking_confirmed: ["code", "date", "slot", "link"],
  technician_assigned: ["code", "name", "phone", "otp"],
  on_the_way: ["code", "name"],
  job_completed: ["code", "amount"],
  revisit_approved: ["code", "date", "slot"],
  partner_welcome: ["link"],
};

export function isSmsTemplate(value: string): value is SmsTemplate {
  return (SMS_TEMPLATES as readonly string[]).includes(value);
}

/** The customer notifications that have an SMS twin. The start code rides on the assignment SMS. */
const BY_NOTICE: Partial<Record<NotificationType, SmsTemplate>> = {
  booking_created: "booking_confirmed",
  booking_assigned: "technician_assigned",
  journey_started: "on_the_way",
  job_completed: "job_completed",
  payment_due: "job_completed", // "Job done + amount" fits the pay-online ending too (P7-T02)
  revisit_approved: "revisit_approved", // P8-T13
};

export function smsTemplateFor(type: NotificationType): SmsTemplate | null {
  return BY_NOTICE[type] ?? null;
}

/**
 * The customer gets the SMS instead of the push (never both) when push can't reach them: the
 * booking came by phone / WhatsApp / walk-in, or they have no push subscription on the customer
 * app. Only while staff leave status SMS on and the template is set up — otherwise the push goes
 * as before, so a missing template never leaves the customer with nothing.
 */
export function wantsSms(f: { source: BookingSource; hasPush: boolean; enabled: boolean; ready: boolean }): boolean {
  return f.enabled && f.ready && (f.source !== "app" || !f.hasPush);
}

const ASSIGNED: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived"];

/** What staff may send again from the booking page, for the booking as it is now. */
export function resendableTemplates(status: BookingStatus, hasMechanic: boolean): SmsTemplate[] {
  if (status === "cancelled") return [];
  const out: SmsTemplate[] = ["booking_confirmed"];
  if (hasMechanic && ASSIGNED.includes(status)) out.push("technician_assigned");
  if (hasMechanic && status === "on_the_way") out.push("on_the_way");
  if (status === "completed") out.push("job_completed");
  return out;
}

const MIN = 60_000;
/** Past this age a queued SMS is no longer news: the retry cron leaves it. */
export function smsMaxAgeMs(template: SmsTemplate): number {
  return template === "on_the_way" ? 30 * MIN : 12 * 60 * MIN;
}

// ── Variables ─────────────────────────────────────────────────────────────────
// Plain ASCII (no ₹, no en dash) so an English SMS stays one 160-character GSM part. DLT allows
// at most 30 characters in a {#var#}; only `link` (a {#url#}) is longer.

const VAR_MAX = 30;
const SLOTS: Record<TimeSlot, string> = { "09_12": "9 AM-12 PM", "12_15": "12-3 PM", "15_18": "3-6 PM", "18_20": "6-8 PM" };
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** `2026-12-08` → `8 Dec`. */
export function smsDate(date: string): string {
  return DAY.format(new Date(`${date}T00:00:00Z`));
}

/** 125050 paise → `1,250.50`; 125000 → `1,250` (the template says "Rs."). */
export function smsAmount(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
}

/** `+919876543210` → `9876543210` (a number SMS apps can dial). */
export function smsPhone(e164: string): string {
  return e164.replace(/^\+91/, "");
}

/** `+919876543210` → `919876543210` (MSG91's `mobiles`). */
export function msg91Mobile(e164: string): string {
  return e164.replace(/^\+/, "");
}

/** Keeps a value inside DLT's limit and in ASCII (a name typed in Hindi becomes "Technician"). */
export function smsText(value: string, fallback: string): string {
  const ascii = value
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (ascii || fallback).slice(0, VAR_MAX).trim();
}

export type SmsFacts = {
  code: string;
  date: string;
  slot: TimeSlot;
  /** The track page with the code filled in. */
  link: string;
  mechanicName: string | null;
  mechanicPhone: string | null;
  otp: string | null;
  totalDuePaise: number;
};

export type SmsVars = Record<string, string>;

/** The variables a booking template needs, or null when the booking can't fill them (no technician yet). */
export function bookingSmsVars(template: Exclude<SmsTemplate, "partner_welcome">, f: SmsFacts): SmsVars | null {
  switch (template) {
    case "booking_confirmed":
      return { code: f.code, date: smsDate(f.date), slot: SLOTS[f.slot], link: f.link };
    case "technician_assigned":
      if (!f.mechanicName || !f.mechanicPhone || !f.otp) return null;
      return { code: f.code, name: smsText(f.mechanicName, "Technician"), phone: smsPhone(f.mechanicPhone), otp: f.otp };
    case "on_the_way":
      if (!f.mechanicName) return null;
      return { code: f.code, name: smsText(f.mechanicName, "Technician") };
    case "job_completed":
      return { code: f.code, amount: smsAmount(f.totalDuePaise) };
    case "revisit_approved":
      return { code: f.code, date: smsDate(f.date), slot: SLOTS[f.slot] };
  }
}
