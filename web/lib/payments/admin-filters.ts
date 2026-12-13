import { addDays, isValidDate, istInstant } from "@/lib/bookings/slots";
import { paymentMethods, paymentTxnStatuses, type PaymentMethod, type PaymentTxnStatus } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";

/*
 * Finance views (AC-T15, 09 §6.5): the URL query of /admin/payments, read the same way by the page
 * and the CSV action. A search finds one payment whatever its date; the dates are IST, inclusive.
 */

export const PAYMENT_TABS = ["payments", "follow_up", "invoices"] as const;
export type PaymentTab = (typeof PAYMENT_TABS)[number];

/** Rows a list shows (the CSV goes up to the export cap). */
export const PAYMENTS_PAGE_ROWS = 100;
export const DEFAULT_RANGE_DAYS = 30;
export const MAX_RANGE_DAYS = 366;
/** An online payment started this long ago and never received needs a follow-up. */
export const FOLLOW_UP_AFTER_MINUTES = 30;
export const FOLLOW_UP_DAYS = 30;
const SEARCH_MAX = 60;

export type PaymentSearch =
  | { kind: "payment_id"; value: string }
  | { kind: "order_id"; value: string }
  | { kind: "refund_id"; value: string }
  | { kind: "invoice"; value: string }
  | { kind: "code"; value: string }
  | { kind: "code_part"; value: string };

export type PaymentFilters = {
  q: string;
  search: PaymentSearch | null;
  method: PaymentMethod | null;
  status: PaymentTxnStatus | null;
  from: string;
  to: string;
};

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function parsePaymentTab(value: unknown): PaymentTab {
  return PAYMENT_TABS.find((t) => t === value) ?? "payments";
}

/** What a search box text is: a Razorpay id, an invoice number, a whole booking code or part of one. */
export function classifySearch(raw: string): PaymentSearch | null {
  const q = raw.trim().slice(0, SEARCH_MAX);
  if (!q) return null;
  if (/^pay_[A-Za-z0-9]+$/.test(q)) return { kind: "payment_id", value: q };
  if (/^order_[A-Za-z0-9]+$/.test(q)) return { kind: "order_id", value: q };
  if (/^rfnd_[A-Za-z0-9]+$/.test(q)) return { kind: "refund_id", value: q };
  if (q.includes("/")) return { kind: "invoice", value: q.toUpperCase() };
  if (/^GC\d{4}-\d{5}$/i.test(q)) return { kind: "code", value: q.toUpperCase() };
  if (/^[A-Za-z0-9-]+$/.test(q)) return { kind: "code_part", value: q.toUpperCase() };
  return null;
}

function day(value: unknown, fallback: string, today: string): string {
  const v = str(value);
  return isValidDate(v) && v <= today ? v : fallback;
}

/** Number of days from `from` to `to` (both IST dates). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function parsePaymentFilters(query: Record<string, unknown>, now: Date): PaymentFilters {
  const today = todayIST(now);
  const to = day(query.to, today, today);
  let from = day(query.from, addDays(to, -(DEFAULT_RANGE_DAYS - 1)), today);
  if (from > to) from = to;
  if (daysBetween(from, to) >= MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  const q = str(query.q).slice(0, SEARCH_MAX);
  return {
    q,
    search: classifySearch(q),
    method: paymentMethods.find((m) => m === query.method) ?? null,
    status: paymentTxnStatuses.find((s) => s === query.status) ?? null,
    from,
    to,
  };
}

/** The instants an IST date range covers: [start of `from`, start of the day after `to`). */
export function rangeOf(from: string, to: string): { start: Date; end: Date } {
  return { start: istInstant(from, 0), end: istInstant(addDays(to, 1), 0) };
}

/** A month in India time, `YYYY-MM`; anything else (or a future month) is this month. */
export function parseMonth(value: unknown, now: Date): string {
  const current = todayIST(now).slice(0, 7);
  const v = str(value);
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v <= current ? v : current;
}

/** The instants a month covers in India time. */
export function monthRange(month: string): { start: Date; end: Date } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: istInstant(`${month}-01`, 0), end: istInstant(`${next}-01`, 0) };
}

/** The query string of the Payments tab (only what differs from an empty form). */
export function paymentsQuery(f: Pick<PaymentFilters, "q" | "method" | "status" | "from" | "to">): Record<string, string> {
  return {
    ...(f.q ? { q: f.q } : {}),
    ...(f.method ? { method: f.method } : {}),
    ...(f.status ? { status: f.status } : {}),
    from: f.from,
    to: f.to,
  };
}

/** Paise as the CSV writes them: "1234.00" (no ₹, no grouping, so Excel reads a number). */
export function inr(paise: number): string {
  return (paise / 100).toFixed(2);
}
