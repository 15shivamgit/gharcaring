import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { profiles, pushSubscriptions } from "@/lib/db/schema";
import { saveOwnPushSubscription } from "@/lib/data/notifications";
import { TEST_PUSH_GAP_MS, sendTestPush } from "@/lib/services/push";
import { readVapidKeys } from "@/lib/push/vapid";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P6-T02: the profile's test notification — to the caller's own subscription, in their language,
// at most one per 30 s, and a dead subscription (404/410) deleted.

const db = requireDb();
const created: string[] = [];
let c: Actor;
let m: Actor;
let stranger: Actor;

function pair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { pub: ecdh.getPublicKey().toString("base64url"), priv: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url") };
}
const server = pair();
const keys = readVapidKeys({ VAPID_PUBLIC_KEY: server.pub, VAPID_PRIVATE_KEY: server.priv, VAPID_SUBJECT: "mailto:support@gharcare.example" })!;
const browser = pair();
const browserKey = browser.pub;
const AUTH = Buffer.alloc(16, 9).toString("base64url");
let n = 0;
const endpoint = () => `https://fcm.googleapis.com/fcm/send/test-push-${++n}-${Date.now()}`;
const answer = (status: number) => vi.fn(async (..._args: unknown[]) => new Response(null, { status }));

/** What the phone does with the body (RFC 8291), with the fake browser's private key. */
function decrypt(body: Uint8Array): unknown {
  const message = Buffer.from(body);
  const salt = message.subarray(0, 16);
  const asPublic = message.subarray(21, 86);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(Buffer.from(browser.priv, "base64url"));
  const uaPublic = Buffer.from(browser.pub, "base64url");
  const ikm = Buffer.from(hkdfSync("sha256", ua.computeSecret(asPublic), Buffer.from(AUTH, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const data = message.subarray(86);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const padded = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  return JSON.parse(padded.subarray(0, -1).toString("utf8"));
}

async function subscribe(actor: Actor, app: "customer" | "partner" = "customer") {
  const e = endpoint();
  await saveOwnPushSubscription(actor, { endpoint: e, keys: { p256dh: browserKey, auth: AUTH }, app });
  return e;
}
const row = async (e: string) => (await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, e)))[0];

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

beforeAll(async () => {
  c = await createTestUser("customer");
  m = await createTestMechanic("approved");
  stranger = await createTestUser("customer");
  created.push(c.userId, m.userId, stranger.userId);
  await db.update(profiles).set({ preferredLocale: "hi" }).where(eq(profiles.id, m.userId));
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("sendTestPush", () => {
  it("sends to this phone's subscription, opening the profile; remembers when", async () => {
    const e = await subscribe(c);
    const fetchImpl = answer(201);
    const now = new Date();
    expect(await sendTestPush(c, e, { keys, fetchImpl: fetchImpl as typeof fetch, now })).toBe("sent");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(e);
    expect(init.headers).toMatchObject({ Urgency: "high", TTL: "120", "Content-Encoding": "aes128gcm" });
    expect((await row(e))!.lastUsedAt?.getTime()).toBe(now.getTime());
  });

  it("one per 30 s per phone", async () => {
    const e = await subscribe(c);
    const fetchImpl = answer(201);
    const t0 = new Date();
    expect(await sendTestPush(c, e, { keys, fetchImpl: fetchImpl as typeof fetch, now: t0 })).toBe("sent");
    expect(await sendTestPush(c, e, { keys, fetchImpl: fetchImpl as typeof fetch, now: new Date(t0.getTime() + 5_000) })).toBe("too_soon");
    expect(await sendTestPush(c, e, { keys, fetchImpl: fetchImpl as typeof fetch, now: new Date(t0.getTime() + TEST_PUSH_GAP_MS + 1) })).toBe("sent");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("two taps at once: one push", async () => {
    const e = await subscribe(c);
    const fetchImpl = answer(201);
    const now = new Date();
    const results = await Promise.all([1, 2].map(() => sendTestPush(c, e, { keys, fetchImpl: fetchImpl as typeof fetch, now })));
    expect(results.sort()).toEqual(["sent", "too_soon"]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("a dead subscription (410): its row goes", async () => {
    const e = await subscribe(m, "partner");
    expect(await sendTestPush(m, e, { keys, fetchImpl: answer(410) as typeof fetch })).toBe("gone");
    expect(await row(e)).toBeUndefined();
  });

  it("the push service failing: 'failed', the row stays", async () => {
    const e = await subscribe(c);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await sendTestPush(c, e, { keys, fetchImpl: answer(500) as typeof fetch })).toBe("failed");
    spy.mockRestore();
    expect(await row(e)).toBeDefined();
  });

  it("push not set up: unavailable, nothing sent", async () => {
    const e = await subscribe(c);
    const fetchImpl = answer(201);
    expect(await sendTestPush(c, e, { keys: null, fetchImpl: fetchImpl as typeof fetch })).toBe("unavailable");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("someone else's endpoint, or one never saved: NOT_FOUND; garbage: VALIDATION", async () => {
    const e = await subscribe(c);
    await rejects(sendTestPush(stranger, e, { keys, fetchImpl: answer(201) as typeof fetch }), "NOT_FOUND");
    await rejects(sendTestPush(c, endpoint(), { keys, fetchImpl: answer(201) as typeof fetch }), "NOT_FOUND");
    await rejects(sendTestPush(c, "", { keys }), "VALIDATION");
    await rejects(sendTestPush(c, { endpoint: e }, { keys }), "VALIDATION");
  });

  it("the message is in the user's language and opens their app's profile", async () => {
    const e = await subscribe(m, "partner");
    const fetchImpl = answer(201);
    await sendTestPush(m, e, { keys, fetchImpl: fetchImpl as typeof fetch });
    const body = (fetchImpl.mock.calls[0]![1] as RequestInit).body as Uint8Array;
    expect(decrypt(body)).toEqual({
      web_push: 8030,
      notification: {
        title: "नोटिफ़िकेशन चालू हैं",
        body: "यह GharCare की ओर से टेस्ट है। आपकी अपडेट ऐसे ही आएँगी।",
        navigate: expect.stringMatching(/^https?:\/\/[^/]+\/hi\/partner\/profile$/),
        lang: "hi",
        tag: "test",
      },
    });
  });
});
