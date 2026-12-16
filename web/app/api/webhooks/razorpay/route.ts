import { getDatabaseUrl } from "@/lib/db/env";
import { handleRazorpayWebhook, MAX_WEBHOOK_BYTES } from "@/lib/services/payment-webhooks";
import { readTextCapped } from "@/lib/utils/request";

/**
 * Razorpay webhooks (P7-T03, 05 §6.3): `payment.captured`, `payment.failed`, `refund.processed`.
 * No session — the `X-Razorpay-Signature` HMAC of the raw body is the check. Idempotent per
 * `X-Razorpay-Event-Id`. 2xx tells Razorpay to stop; anything else, it retries for 24 h.
 */
export async function POST(request: Request) {
  if (!getDatabaseUrl()) return json({ error: "NO_DATABASE" }, 503);
  // Stops reading past the limit, also for a chunked body with no Content-Length (P8-T05).
  const body = await readTextCapped(request, MAX_WEBHOOK_BYTES);
  if (body === null) return json({ error: "TOO_LARGE" }, 413);
  try {
    const answer = await handleRazorpayWebhook(body, {
      signature: request.headers.get("x-razorpay-signature"),
      eventId: request.headers.get("x-razorpay-event-id"),
    });
    return json(answer.body, answer.status);
  } catch (error) {
    console.error("[webhooks] razorpay failed", error instanceof Error ? error.message : error);
    return json({ error: "SERVER_ERROR" }, 500);
  }
}

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
