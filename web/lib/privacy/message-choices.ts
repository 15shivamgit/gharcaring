import { z } from "zod";

/**
 * The two optional message choices (P8-T01, guides/05 §5.2): marketing "Offers and tips" on
 * WhatsApp / SMS (customers only) and booking / job "Updates on WhatsApp" (customers and partners).
 * Both are off unless the user ticks them.
 */
export type MessageChoices = { marketing: boolean; whatsapp: boolean };

export const NO_CHOICES: MessageChoices = { marketing: false, whatsapp: false };

export const messageChoicesInput = z.object({ marketing: z.boolean(), whatsapp: z.boolean() }).strict();

/** The checkboxes `marketing` and `whatsapp` of a posted form (a ticked box sends "on"). */
export function readMessageChoices(formData: FormData): MessageChoices {
  return { marketing: formData.get("marketing") === "on", whatsapp: formData.get("whatsapp") === "on" };
}

/** Partners aren't asked about offers and tips; only customers are. */
export function asksMarketing(role: string | null): boolean {
  return role === "customer";
}

/**
 * The new opt-in time for WhatsApp updates: ticking again keeps the first consent time, unticking
 * clears it (null = off).
 */
export function nextOptInAt(current: Date | null, on: boolean, now: Date): Date | null {
  if (!on) return null;
  return current ?? now;
}
