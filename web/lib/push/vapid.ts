import "server-only";
import { createECDH, createPrivateKey, sign, type KeyObject } from "node:crypto";

/*
 * VAPID (RFC 8292): the server's identity towards the push services. Keys come from env
 * (`pnpm push:keys` makes a pair, 05-external-services §5); the public key also goes to the
 * browser, which ties each subscription to it.
 */

export type VapidKeys = { publicKey: string; privateKey: KeyObject; subject: string };
type Env = Record<string, string | undefined>;

/** A token is good for 12 h (push services accept up to 24 h). */
export const VAPID_TOKEN_TTL_S = 12 * 60 * 60;

const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/; // 65 bytes, uncompressed P-256 point
const PRIVATE_KEY = /^[A-Za-z0-9_-]{43}$/; // 32 bytes
const SUBJECT = /^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s/]+\S*)$/;

/**
 * The VAPID keys from env, or null when push isn't set up — or when the values are malformed or
 * the two keys aren't a pair, so a bad paste turns push off instead of failing every send.
 */
export function readVapidKeys(env: Env = process.env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKeyB64 = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!PUBLIC_KEY.test(publicKey) || !PRIVATE_KEY.test(privateKeyB64) || !SUBJECT.test(subject)) return null;
  const raw = Buffer.from(publicKey, "base64url");
  if (raw[0] !== 4) return null;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(privateKeyB64, "base64url"));
    if (!ecdh.getPublicKey().equals(raw)) return null;
  } catch {
    return null; // not a valid P-256 private key
  }
  const privateKey = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: privateKeyB64, x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") },
    format: "jwk",
  });
  return { publicKey, privateKey, subject };
}

/** The public key for the browser's `applicationServerKey`, when push is set up. */
export function vapidPublicKey(env: Env = process.env): string | null {
  return readVapidKeys(env)?.publicKey ?? null;
}

const b64json = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The `Authorization` header for a push to `endpoint`: a signed ES256 JWT for its origin, plus our key. */
export function vapidAuthorization(keys: VapidKeys, endpoint: string, nowMs: number = Date.now()): string {
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + VAPID_TOKEN_TTL_S, sub: keys.subject };
  const unsigned = `${b64json({ typ: "JWT", alg: "ES256" })}.${b64json(claims)}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: keys.privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}
