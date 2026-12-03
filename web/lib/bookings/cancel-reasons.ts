/*
 * Quick reasons in the customer's cancel dialog (P2-T07). The client sends the key; the booking
 * stores the English text, so ops read every reason the same way whatever the customer's language.
 */
export const CANCEL_REASONS = {
  changed_plans: "Changed my plans",
  fixed: "The problem is fixed",
  mistake: "Booked by mistake",
  other: "Other reason",
} as const;

export type CancelReasonKey = keyof typeof CANCEL_REASONS;

export function cancelReasonText(key: unknown): string | null {
  return typeof key === "string" && Object.hasOwn(CANCEL_REASONS, key) ? CANCEL_REASONS[key as CancelReasonKey] : null;
}
