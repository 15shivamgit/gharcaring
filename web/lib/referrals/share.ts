/* Refer a friend (P9-T02, 06 §17.2): the WhatsApp share link and a reward's state. */

/** wa.me without a number: WhatsApp asks whom to send it to. */
export function whatsappShareHref(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export type RewardState = "available" | "used" | "expired";

/** Used beats expired: a reward spent on a booking stays "used" after its last day. */
export function rewardState(r: { used: boolean; validUntil: string | null }, today: string): RewardState {
  if (r.used) return "used";
  return r.validUntil !== null && r.validUntil < today ? "expired" : "available";
}
