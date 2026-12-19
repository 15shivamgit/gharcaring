import { z } from "zod";
import { CITIES } from "@/lib/catalog/cities";
import type { LeadSource, LeadType } from "@/lib/db/schema/enums";
import {
  CLOSE_REASON_MAX,
  CLOSE_REASON_MIN,
  CONTACT_MESSAGE_MAX,
  CONTACT_MESSAGE_MIN,
  FOLLOW_UP_MAX_DAYS,
  LEAD_FORMS,
  LEAD_NOTE_MAX,
  NAME_MAX_LENGTH,
  SHORT_MESSAGE_MAX,
  type LeadForm,
} from "@/lib/leads/constants";
import { indianMobile } from "./booking";

/*
 * Leads input rules (AC-T23, 09 §6.7b). The public forms and lib/services/leads.ts run the same
 * schema; staff changes (note, close reason, follow-up time) too.
 */

const FORM_SOURCES: Record<LeadForm, readonly LeadSource[]> = {
  contact: ["contact_page"],
  callback: ["service_page", "booking_help"],
  partner: ["partner_page"],
  area: ["area_check"],
};

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;
const clean = (s: string) => s.trim().replace(/\s+/g, " ");
const cityKeys = CITIES.map((c) => c.key) as [string, ...string[]];

/** What a public form sends (a Server Action argument, so every field is checked). */
export const publicLeadInput = z
  .object({
    form: z.enum(LEAD_FORMS),
    source: z.enum(["contact_page", "service_page", "booking_help", "partner_page", "area_check"]),
    /** Contact form only: "bulk" makes a `bulk_amc` lead. */
    topic: z.enum(["general", "bulk"]).default("general"),
    name: z.string().transform(clean).pipe(z.string().min(2, "name").max(NAME_MAX_LENGTH, "name")),
    phone: indianMobile,
    email: z
      .string()
      .trim()
      .max(120, "email")
      .optional()
      .transform((s) => s || null)
      .pipe(z.email("email").nullable()),
    /** A city key, or "other" (stored as no city). */
    city: z.enum([...cityKeys, "other"], "city").transform((key) => CITIES.find((c) => c.key === key)?.en ?? null),
    message: z
      .string()
      .optional()
      .transform((s) => (s?.trim() ? s.trim() : null)),
    /** The service's slug (call-back from a service page or the booking wizard). */
    service: z
      .string()
      .regex(/^[a-z0-9-]{1,64}$/)
      .optional(),
    /** "Notify me" from the PIN check (P4-T05): the PIN that isn't served yet. */
    pincode: z
      .string()
      .transform((s) => s.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^[1-9][0-9]{5}$/, "pincode"))
      .optional(),
    /** Ticked "Send me offers and tips on WhatsApp and SMS". */
    marketing: z.boolean().default(false),
    /** The hidden honeypot field; people never fill it. */
    website: z.string().max(200).optional(),
    utm: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((v, ctx) => {
    if (!FORM_SOURCES[v.form].includes(v.source)) ctx.addIssue({ code: "custom", path: ["source"], message: "source" });
    if (v.form === "area" && !v.pincode) ctx.addIssue({ code: "custom", path: ["pincode"], message: "pincode" });
    const max = v.form === "contact" ? CONTACT_MESSAGE_MAX : SHORT_MESSAGE_MAX;
    if (v.form === "contact" && (v.message?.length ?? 0) < CONTACT_MESSAGE_MIN) ctx.addIssue({ code: "custom", path: ["message"], message: "message" });
    if ((v.message?.length ?? 0) > max) ctx.addIssue({ code: "custom", path: ["message"], message: "message" });
  })
  .transform((v) => ({
    type: leadTypeOf(v.form, v.topic),
    source: v.source,
    name: v.name,
    phone: v.phone,
    email: v.form === "contact" ? v.email : null,
    city: v.city,
    // The PIN check's "Notify me" stores just the PIN (03 "Notify me").
    message: v.form === "area" ? `PIN ${v.pincode}` : v.message,
    service: v.form === "callback" ? (v.service ?? null) : null,
    marketing: v.marketing,
    honeypot: Boolean(v.website?.trim()),
    utm: utmOf(v.utm),
  }));
export type PublicLeadInput = z.input<typeof publicLeadInput>;
export type PublicLead = z.output<typeof publicLeadInput>;

function leadTypeOf(form: LeadForm, topic: "general" | "bulk"): LeadType {
  if (form === "callback") return "callback";
  if (form === "partner") return "partner_enquiry";
  if (form === "area") return "area_interest";
  return topic === "bulk" ? "bulk_amc" : "contact";
}

/** Only the three UTM keys, as short strings; null when none. */
function utmOf(input: Record<string, unknown> | undefined): Record<string, string> | null {
  const utm: Record<string, string> = {};
  for (const key of UTM_KEYS) {
    const value = input?.[key];
    if (typeof value === "string" && value.trim()) utm[key] = value.trim().slice(0, 100);
  }
  return Object.keys(utm).length ? utm : null;
}

/** The field a failed public form points at (the first issue's path, or its message). */
export function leadErrorField(error: z.ZodError): string {
  const issue = error.issues[0];
  const key = issue?.path[0];
  return typeof key === "string" ? key : (issue?.message ?? "form");
}

export const leadNoteInput = z.string().trim().min(1).max(LEAD_NOTE_MAX);

export const closeReasonInput = z.string().trim().min(CLOSE_REASON_MIN).max(CLOSE_REASON_MAX);

const IST_OFFSET_MS = 330 * 60_000;

/** "2026-12-09T15:30" read as India time → the instant; null when it isn't one. */
export function istLocalToDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const utc = Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MS;
  const date = new Date(utc);
  // 2026-02-31 would roll over into March: refuse it.
  const back = new Date(utc + IST_OFFSET_MS);
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? date : null;
}

/** The instant as an India-time "YYYY-MM-DDTHH:mm" (a datetime-local input's value). */
export function dateToIstLocal(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
}

/** A follow-up time (India time, from a datetime-local input): after `now`, at most 90 days ahead. */
export function followUpAt(value: unknown, now: Date): Date | null {
  const date = typeof value === "string" ? istLocalToDate(value) : null;
  if (!date || date.getTime() <= now.getTime()) return null;
  return date.getTime() - now.getTime() <= FOLLOW_UP_MAX_DAYS * 86_400_000 ? date : null;
}
