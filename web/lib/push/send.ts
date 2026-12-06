import "server-only";
import { isPushEndpoint } from "@/lib/validation/push";
import { encryptPushPayload } from "./encrypt";
import type { PushMessage } from "./message";
import { vapidAuthorization, type VapidKeys } from "./vapid";

/*
 * Sends one Web Push message to one subscription (RFC 8030): encrypted body (RFC 8291), VAPID
 * header (RFC 8292). Best effort: the caller decides what a failure means (P6-T03 retries; a
 * 404/410 means the subscription is gone and its row should be deleted).
 */

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushUrgency = "very-low" | "low" | "normal" | "high";
export type PushOptions = {
  /** How long the push service keeps it for a phone that's offline. */
  ttlSeconds?: number;
  /** `high` wakes a sleeping phone at once (new job offers). */
  urgency?: PushUrgency;
  /** A queued message with the same topic is replaced (≤ 32 base64url characters). */
  topic?: string;
};
export type PushResult = { ok: true } | { ok: false; gone: boolean; status: number | null };

export const DEFAULT_PUSH_TTL_S = 12 * 60 * 60;
export const PUSH_TIMEOUT_MS = 10_000;
const TOPIC = /^[A-Za-z0-9_-]{1,32}$/;

export async function sendPush(
  keys: VapidKeys,
  target: PushTarget,
  message: PushMessage,
  { ttlSeconds = DEFAULT_PUSH_TTL_S, urgency = "normal", topic }: PushOptions = {},
  { fetchImpl = fetch, now = Date.now() }: { fetchImpl?: typeof fetch; now?: number } = {},
): Promise<PushResult> {
  // Saved rows were checked on the way in; check again before the server POSTs anywhere.
  if (!isPushEndpoint(target.endpoint)) return { ok: false, gone: true, status: null };
  let body: Buffer;
  try {
    body = encryptPushPayload(JSON.stringify(message), target);
  } catch (error) {
    if (error instanceof RangeError) throw error; // our message is too big: a bug, not the phone
    return { ok: false, gone: true, status: null }; // keys that can never work
  }
  const headers: Record<string, string> = {
    Authorization: vapidAuthorization(keys, target.endpoint, now),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(Math.max(0, Math.trunc(ttlSeconds))),
    Urgency: urgency,
  };
  if (topic && TOPIC.test(topic)) headers.Topic = topic;
  try {
    const res = await fetchImpl(target.endpoint, {
      method: "POST",
      headers,
      body: new Uint8Array(body),
      redirect: "manual", // never follow a push service elsewhere
      cache: "no-store",
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    if (res.status >= 200 && res.status < 300) return { ok: true };
    return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch {
    return { ok: false, gone: false, status: null }; // network error or timeout: try again later
  }
}
