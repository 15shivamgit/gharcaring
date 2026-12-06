// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createECDH, createPublicKey, verify } from "node:crypto";
import { VAPID_TOKEN_TTL_S, readVapidKeys, vapidAuthorization, vapidPublicKey } from "./vapid";

// P6-T02: VAPID keys from env (RFC 8292) and the signed Authorization header.

function pair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { pub: ecdh.getPublicKey().toString("base64url"), priv: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url") };
}
const A = pair();
const B = pair();
const env = (over: Record<string, string | undefined> = {}) => ({
  VAPID_PUBLIC_KEY: A.pub,
  VAPID_PRIVATE_KEY: A.priv,
  VAPID_SUBJECT: "mailto:support@gharcare.example",
  ...over,
});

describe("readVapidKeys", () => {
  it("reads a matching pair and a subject (spaces trimmed)", () => {
    const keys = readVapidKeys(env({ VAPID_PUBLIC_KEY: ` ${A.pub} ` }));
    expect(keys).toMatchObject({ publicKey: A.pub, subject: "mailto:support@gharcare.example" });
    expect(readVapidKeys(env({ VAPID_SUBJECT: "https://gharcare.example" }))?.subject).toBe("https://gharcare.example");
    expect(vapidPublicKey(env())).toBe(A.pub);
  });

  it.each([
    ["nothing set", { VAPID_PUBLIC_KEY: undefined, VAPID_PRIVATE_KEY: undefined, VAPID_SUBJECT: undefined }],
    ["no subject", { VAPID_SUBJECT: "" }],
    ["a subject that isn't mailto/https", { VAPID_SUBJECT: "support@gharcare.example" }],
    ["a short public key", { VAPID_PUBLIC_KEY: A.pub.slice(1) }],
    ["a public key that isn't an uncompressed point", { VAPID_PUBLIC_KEY: `A${A.pub.slice(1)}` }],
    ["a short private key", { VAPID_PRIVATE_KEY: A.priv.slice(1) }],
    ["keys from two different pairs", { VAPID_PRIVATE_KEY: B.priv }],
    ["a private key outside the curve", { VAPID_PRIVATE_KEY: Buffer.alloc(32, 0xff).toString("base64url") }],
  ])("is null with %s", (_name, over) => {
    expect(readVapidKeys(env(over))).toBeNull();
    expect(vapidPublicKey(env(over))).toBeNull();
  });
});

describe("vapidAuthorization", () => {
  it("a JWT for the push service's origin, valid 12 h, signed with our key (ES256)", () => {
    const keys = readVapidKeys(env())!;
    const now = Date.parse("2026-12-06T10:00:00.000Z");
    const header = vapidAuthorization(keys, "https://fcm.googleapis.com/fcm/send/abc:def", now);
    const [, token, k] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(A.pub);
    const [h, c, s] = token!.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(Buffer.from(c!, "base64url").toString())).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: now / 1000 + VAPID_TOKEN_TTL_S,
      sub: "mailto:support@gharcare.example",
    });
    const raw = Buffer.from(A.pub, "base64url");
    const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") }, format: "jwk" });
    const signature = Buffer.from(s!, "base64url");
    expect(signature).toHaveLength(64); // raw r || s, as JWS wants
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature)).toBe(true);
  });
});
