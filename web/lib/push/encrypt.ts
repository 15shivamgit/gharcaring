import "server-only";
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";

/*
 * Web Push message encryption (RFC 8291) with the aes128gcm content coding (RFC 8188), on
 * node:crypto — checked against the RFC's own example (encrypt.test.ts). One record per message.
 */

/** The record size we declare (one record holds the whole message). */
export const RECORD_SIZE = 4096;
/** salt (16) + record size (4) + key id length (1) + our public key (65). */
const HEADER_BYTES = 86;
/** Push services take bodies up to 4096 bytes: header + plaintext + delimiter (1) + GCM tag (16). */
export const MAX_PLAINTEXT_BYTES = 4096 - HEADER_BYTES - 1 - 16;

const KEY_INFO = Buffer.from("WebPush: info\0");
const CEK_INFO = Buffer.from("Content-Encoding: aes128gcm\0");
const NONCE_INFO = Buffer.from("Content-Encoding: nonce\0");

const hkdf = (ikm: Buffer, salt: Buffer, info: Buffer, length: number) => Buffer.from(hkdfSync("sha256", ikm, salt, info, length));

/**
 * Encrypts `plaintext` for one browser subscription (its base64url `p256dh` key and `auth`
 * secret). `salt` and `senderPrivateKey` are random per message; tests pass the RFC's.
 */
export function encryptPushPayload(
  plaintext: string | Uint8Array,
  subscription: { p256dh: string; auth: string },
  { salt = randomBytes(16), senderPrivateKey }: { salt?: Buffer; senderPrivateKey?: Buffer } = {},
): Buffer {
  const data = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : Buffer.from(plaintext);
  if (data.length > MAX_PLAINTEXT_BYTES) throw new RangeError(`push payload over ${MAX_PLAINTEXT_BYTES} bytes`);
  const uaPublic = Buffer.from(subscription.p256dh, "base64url");
  const authSecret = Buffer.from(subscription.auth, "base64url");
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new TypeError("bad subscription keys");

  const sender = createECDH("prime256v1");
  if (senderPrivateKey) sender.setPrivateKey(senderPrivateKey);
  else sender.generateKeys();
  const asPublic = sender.getPublicKey();
  const ecdhSecret = sender.computeSecret(uaPublic);

  const ikm = hkdf(ecdhSecret, authSecret, Buffer.concat([KEY_INFO, uaPublic, asPublic]), 32);
  const cek = hkdf(ikm, salt, CEK_INFO, 16);
  const nonce = hkdf(ikm, salt, NONCE_INFO, 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02: the delimiter of the last (only) record, no padding.
  const body = Buffer.concat([cipher.update(Buffer.concat([data, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(HEADER_BYTES);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(65, 20);
  asPublic.copy(header, 21);
  return Buffer.concat([header, body]);
}
