import { z } from "zod";
import { pushApps } from "@/lib/db/schema/enums";

/*
 * A browser's Web Push subscription (03-data-model §3 `push_subscriptions`): what
 * `PushSubscription.toJSON()` gives (`expirationTime` is ignored), plus which app subscribed.
 */

/**
 * The push services browsers use: FCM (Chrome, Edge on Android, Samsung, Opera), Mozilla, Apple,
 * Windows. The server POSTs to the endpoint (P6-T03), so any other host is refused (SSRF guard).
 */
export const PUSH_SERVICE_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
] as const;

/** https, on a known push service, no credentials or port, at most 1024 printable ASCII chars. */
export function isPushEndpoint(value: string): boolean {
  if (value.length > 1024 || !/^[\x21-\x7e]+$/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return PUSH_SERVICE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

/** base64url of `bytes` bytes (RFC 8291 sizes), padding optional; stored without it. */
const base64url = (chars: number, pad: string) =>
  z
    .string()
    .regex(new RegExp(`^[A-Za-z0-9_-]{${chars}}(${pad})?$`), "invalidKey")
    .transform((s) => s.replace(/=+$/, ""));

export const pushSubscriptionInput = z.object({
  endpoint: z.string().refine(isPushEndpoint, "invalidEndpoint"),
  keys: z.object({
    p256dh: base64url(87, "="), // a 65-byte uncompressed P-256 public key
    auth: base64url(22, "=="), // a 16-byte secret
  }),
  app: z.enum(pushApps),
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInput>;
