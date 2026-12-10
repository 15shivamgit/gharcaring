/*
 * Razorpay settings (P7-T01, 05 §6.1), read from the environment at request time (server only;
 * changing them needs no rebuild):
 *   RAZORPAY_KEY_ID          — rzp_test_… or rzp_live_… (the public half; Checkout needs it)
 *   RAZORPAY_KEY_SECRET      — signs API calls and payment signatures
 *   RAZORPAY_WEBHOOK_SECRET  — signs webhooks (P7-T03); without it every webhook is refused
 *   RAZORPAY_LIVE            — "on" allows a live key; set only on the production app (hPanel)
 * No key pair, or a malformed one → online payments are off (cash / UPI only). A live key also
 * needs NODE_ENV=production AND RAZORPAY_LIVE=on, else payments are off: `pnpm start` on a laptop
 * (and the e2e server) runs as production and reads .env.local, so NODE_ENV alone isn't enough.
 */

type Env = Record<string, string | undefined>;
export type PaymentsMode = "test" | "live";
export type RazorpayConfig = { keyId: string; keySecret: string; webhookSecret: string | null; mode: PaymentsMode };

const KEY_ID = /^rzp_(test|live)_[A-Za-z0-9]{8,32}$/;
const SECRET = /^[A-Za-z0-9]{8,64}$/;

export function readRazorpayConfig(env: Env = process.env): RazorpayConfig | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim() ?? "";
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim() ?? "";
  const match = KEY_ID.exec(keyId);
  if (!match || !SECRET.test(keySecret)) return null;
  const mode = match[1] as PaymentsMode;
  if (mode === "live" && (env.NODE_ENV !== "production" || env.RAZORPAY_LIVE?.trim() !== "on")) return null;
  const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;
  return { keyId, keySecret, webhookSecret, mode };
}
