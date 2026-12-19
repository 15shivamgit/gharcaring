/*
 * Privacy requests (AC-T16, 09 §6.8): the 30-day promise and the queue's SLA chip. Pure. The
 * privacy policy (P8-L1) must promise the same number of days.
 */

export const PRIVACY_SLA_DAYS = 30;
/** Details, notes and reasons (the forms' maxLength and the service's rule). */
export const PRIVACY_TEXT_MAX = 1000;
/** From this many days before the due date the chip turns amber. */
export const PRIVACY_DUE_SOON_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;

export function privacyDueAt(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + PRIVACY_SLA_DAYS * DAY_MS);
}

export type PrivacySla = { kind: "left" | "overdue"; days: number; tone: "ok" | "soon" | "late" } | { kind: "closed" };

export function privacySla(dueAt: Date, status: "open" | "done" | "rejected", now: Date): PrivacySla {
  if (status !== "open") return { kind: "closed" };
  const ms = dueAt.getTime() - now.getTime();
  if (ms < 0) return { kind: "overdue", days: Math.ceil(-ms / DAY_MS), tone: "late" };
  const days = Math.ceil(ms / DAY_MS);
  return { kind: "left", days, tone: days <= PRIVACY_DUE_SOON_DAYS ? "soon" : "ok" };
}

/** The dashboard's count: open requests due within 7 days, or overdue. */
export function privacyDueSoonBefore(now: Date): Date {
  return new Date(now.getTime() + PRIVACY_DUE_SOON_DAYS * DAY_MS);
}
