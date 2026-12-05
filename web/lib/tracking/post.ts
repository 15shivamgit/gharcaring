import { outcomeOf, type JourneyPayload, type SendOutcome } from "./sender";

/**
 * Sends one position to `POST /api/bookings/[id]/location` and says what the answer means for
 * the sender (07 §3). No network → failed: the fix is dropped and the next try sends the latest.
 * Used by the partner app's JourneyTracker (P5-T03) and the dev GPS simulator (P5-T08).
 */
export async function postJourneyFix(bookingId: string, payload: JourneyPayload): Promise<SendOutcome> {
  try {
    const res = await fetch(`/api/bookings/${bookingId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    return outcomeOf(res.status, await res.json().catch(() => null));
  } catch {
    return { kind: "failed" };
  }
}
