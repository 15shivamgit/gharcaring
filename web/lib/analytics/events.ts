import { z } from "zod";

/*
 * First-party analytics events (ADR-018, 03-data-model `analytics_events`, NFR-M-04).
 * Only allow-listed event names and property keys are stored, and values that look like
 * personal data (phone numbers, e-mail addresses, long digit runs) are rejected.
 */

export const ANALYTICS_EVENTS = [
  "page_view",
  "service_viewed",
  "booking_step_viewed",
  "booking_confirmed",
  "booking_abandoned",
  "maps_lookup_failed",
  "address_pin_set",
  "push_enabled",
  "install_prompt_shown",
  "app_installed",
  "payment_started",
  "payment_succeeded",
  "banner_clicked",
  "popup_clicked",
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/** Property keys that may be stored. Anything else (name, phone, address, lat…) is refused. */
export const ANALYTICS_PROP_KEYS = [
  "path",
  "locale",
  "step",
  "service",
  "city",
  "surface",
  "source",
  "outcome",
  "method",
  "photos",
  "standalone",
  "banner",
  "popup",
  // maps_lookup_failed (P4-T03): the length of a failed search, never its text.
  "query_length",
] as const;

/** A record id (e.g. the banner of `banner_clicked`): hex digits, but not a phone number. */
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const looksPersonal = (value: string) =>
  !isUuid(value) &&
  (/@/.test(value) || // e-mail
    /\d{7,}/.test(value.replace(/[\s-]/g, "")) || // phone / account numbers
    /[?#]/.test(value)); // query strings can carry anything (e.g. ?phone=…)

const propValue = z.union([
  z.string().max(120).refine((v) => !looksPersonal(v), "personal data"),
  z.number().finite(),
  z.boolean(),
]);

export const eventPayload = z
  .object({
    event: z.enum(ANALYTICS_EVENTS),
    anonId: z.string().regex(/^[A-Za-z0-9_-]{16,40}$/),
    props: z
      .partialRecord(z.enum(ANALYTICS_PROP_KEYS), propValue)
      .default({})
      .refine((p) => Object.keys(p).length <= 8, "too many props"),
  })
  .strict();

export type EventPayload = z.output<typeof eventPayload>;
export type EventProps = Partial<Record<(typeof ANALYTICS_PROP_KEYS)[number], string | number | boolean>>;

/** Max request body for /api/events, in bytes. */
export const EVENT_MAX_BYTES = 2048;
