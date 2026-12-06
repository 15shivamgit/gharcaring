// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createECDH } from "node:crypto";
import { pushMessage } from "./message";
import { readVapidKeys } from "./vapid";
import { DEFAULT_PUSH_TTL_S, sendPush } from "./send";

// P6-T02: one push to one subscription — headers, body, and what each answer means.

function pair() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { pub: ecdh.getPublicKey().toString("base64url"), priv: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString("base64url") };
}
const server = pair();
const keys = readVapidKeys({ VAPID_PUBLIC_KEY: server.pub, VAPID_PRIVATE_KEY: server.priv, VAPID_SUBJECT: "mailto:support@gharcare.example" })!;
const browser = pair();
const target = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: browser.pub, auth: Buffer.alloc(16, 7).toString("base64url") };
const message = pushMessage({ title: "Booking confirmed", body: "AC repair", navigate: "https://gharcare.example/en/app" });

const answer = (status: number) => vi.fn(async (..._args: unknown[]) => new Response(null, { status }));

describe("sendPush", () => {
  it("POSTs the encrypted message with VAPID, TTL and urgency; 201 is sent", async () => {
    const fetchImpl = answer(201);
    expect(await sendPush(keys, target, message, {}, { fetchImpl: fetchImpl as typeof fetch, now: Date.parse("2026-12-06T10:00:00Z") })).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(target.endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "manual", cache: "no-store" });
    expect(init.headers).toEqual({
      Authorization: expect.stringMatching(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${server.pub}$`)),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(DEFAULT_PUSH_TTL_S),
      Urgency: "normal",
    });
    const body = init.body as Uint8Array;
    expect(Buffer.from(body.subarray(21, 86)).length).toBe(65); // our one-time public key in the header
    expect(body.length).toBe(86 + JSON.stringify(message).length + 1 + 16);
  });

  it("options: TTL, high urgency, a valid topic (a bad one is left out)", async () => {
    const fetchImpl = answer(201);
    await sendPush(keys, target, message, { ttlSeconds: 90.7, urgency: "high", topic: "booking-b1" }, { fetchImpl: fetchImpl as typeof fetch });
    await sendPush(keys, target, message, { ttlSeconds: -5, topic: "no spaces allowed" }, { fetchImpl: fetchImpl as typeof fetch });
    const h1 = (fetchImpl.mock.calls[0]![1] as RequestInit).headers as Record<string, string>;
    const h2 = (fetchImpl.mock.calls[1]![1] as RequestInit).headers as Record<string, string>;
    expect(h1).toMatchObject({ TTL: "90", Urgency: "high", Topic: "booking-b1" });
    expect(h2.TTL).toBe("0");
    expect(h2).not.toHaveProperty("Topic");
  });

  it.each([
    [404, true],
    [410, true],
    [400, false],
    [413, false],
    [429, false],
    [500, false],
    [301, false],
  ])("answer %i → failed, gone = %s", async (status, gone) => {
    expect(await sendPush(keys, target, message, {}, { fetchImpl: answer(status) as typeof fetch })).toEqual({ ok: false, gone, status });
  });

  it("network error or timeout: failed, not gone (try again later)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await sendPush(keys, target, message, {}, { fetchImpl: fetchImpl as typeof fetch })).toEqual({ ok: false, gone: false, status: null });
  });

  it("an endpoint off the push services, or broken keys: gone, and nothing is sent", async () => {
    const fetchImpl = answer(201);
    expect(await sendPush(keys, { ...target, endpoint: "https://127.0.0.1/x" }, message, {}, { fetchImpl: fetchImpl as typeof fetch })).toEqual({ ok: false, gone: true, status: null });
    expect(await sendPush(keys, { ...target, auth: "AAAA" }, message, {}, { fetchImpl: fetchImpl as typeof fetch })).toEqual({ ok: false, gone: true, status: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("a message too big is our bug: it throws", async () => {
    const big = pushMessage({ title: "x", body: "y".repeat(5000), navigate: "https://gharcare.example/" });
    await expect(sendPush(keys, target, big, {}, { fetchImpl: answer(201) as typeof fetch })).rejects.toThrow(RangeError);
  });

  it("uses the global fetch by default", async () => {
    const fetchImpl = answer(201);
    vi.stubGlobal("fetch", fetchImpl);
    try {
      expect(await sendPush(keys, target, message)).toEqual({ ok: true });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
