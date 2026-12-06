// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { MAX_PLAINTEXT_BYTES, encryptPushPayload } from "./encrypt";

// P6-T02: RFC 8291 §5 and Appendix A — the RFC's own example must come out byte for byte.

const b = (s: string) => Buffer.from(s.replace(/\s+/g, ""), "base64url");
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  uaPrivate: b("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"),
  salt: b("DGv6ra1nlYgDCS1FRnbzlw"),
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  message: b(`DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml
    mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT
    pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN`),
};
const sub = { p256dh: RFC.uaPublic, auth: RFC.auth };

/** What the browser does (RFC 8291 §3.4 reversed), with the user agent's private key. */
function decrypt(message: Buffer, uaPrivate: Buffer, uaPublic: Buffer, auth: Buffer) {
  const salt = message.subarray(0, 16);
  const idLen = message[20]!;
  const asPublic = message.subarray(21, 21 + idLen);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(uaPrivate);
  const secret = ua.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync("sha256", secret, auth, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const body = message.subarray(21 + idLen);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(body.subarray(body.length - 16));
  const padded = Buffer.concat([d.update(body.subarray(0, body.length - 16)), d.final()]);
  expect(padded.at(-1)).toBe(2);
  return padded.subarray(0, -1).toString("utf8");
}

describe("encryptPushPayload", () => {
  it("reproduces the RFC 8291 example exactly", () => {
    const out = encryptPushPayload(RFC.plaintext, sub, { salt: RFC.salt, senderPrivateKey: RFC.asPrivate });
    expect(out.toString("base64url")).toBe(RFC.message.toString("base64url"));
    expect(out.readUInt32BE(16)).toBe(4096);
  });

  it("with fresh keys and salt, the browser can still read it (and no two messages match)", () => {
    const text = JSON.stringify({ title: "तकनीशियन रास्ते में हैं", body: "~12 min" });
    const one = encryptPushPayload(text, sub);
    const two = encryptPushPayload(Buffer.from(text), sub);
    expect(one.equals(two)).toBe(false);
    expect(decrypt(one, RFC.uaPrivate, b(RFC.uaPublic), b(RFC.auth))).toBe(text);
    expect(decrypt(two, RFC.uaPrivate, b(RFC.uaPublic), b(RFC.auth))).toBe(text);
  });

  it("fills a push service's 4096-byte body at most", () => {
    expect(encryptPushPayload("x".repeat(MAX_PLAINTEXT_BYTES), sub)).toHaveLength(4096);
    expect(() => encryptPushPayload("x".repeat(MAX_PLAINTEXT_BYTES + 1), sub)).toThrow(RangeError);
  });

  it("refuses keys of the wrong size", () => {
    expect(() => encryptPushPayload("hi", { p256dh: RFC.uaPublic.slice(0, 40), auth: RFC.auth })).toThrow(TypeError);
    expect(() => encryptPushPayload("hi", { p256dh: RFC.uaPublic, auth: "AAAA" })).toThrow(TypeError);
    expect(() => encryptPushPayload("hi", { p256dh: `A${RFC.uaPublic.slice(1)}`, auth: RFC.auth })).toThrow(TypeError);
  });
});
