import { describe, expect, it, vi } from "vitest";
import { readRazorpayConfig } from "./config";
import { getPaymentsProvider } from "./provider";
import { createRazorpay, MAX_ORDER_PAISE, RAZORPAY_API, RAZORPAY_TIMEOUT_MS } from "./razorpay";
import { hmacSha256Hex } from "./signature";

// P7-T01 (05 §6.1): Razorpay settings, orders and refunds over the REST API (fake fetch), and
// the provider's signature checks.

const KEY_ID = "rzp_test_AbCdEf123456";
const SECRET = "s3cretKeyValue123";
const BOOKING = "0193a5b2-7c1d-7e00-8000-0000000000aa";
const config = { keyId: KEY_ID, keySecret: SECRET, webhookSecret: "hook-secret", mode: "test" as const, apiBase: RAZORPAY_API };

function fake(status: number, body: unknown) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
}
const sent = (fetchImpl: ReturnType<typeof fake>) => {
  const [url, init] = fetchImpl.mock.calls[0]!;
  return { url: String(url), init: init!, body: JSON.parse(String(init!.body)) as Record<string, unknown> };
};

describe("readRazorpayConfig", () => {
  it("needs a well-formed key pair; the webhook secret is optional", () => {
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: ` ${KEY_ID} `, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: " hook " })).toEqual({ keyId: KEY_ID, keySecret: SECRET, webhookSecret: "hook", mode: "test", apiBase: RAZORPAY_API });
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: " " })?.webhookSecret).toBeNull();
    expect(readRazorpayConfig({})).toBeNull();
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: KEY_ID })).toBeNull();
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: "key_123456789", RAZORPAY_KEY_SECRET: SECRET })).toBeNull();
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: "short" })).toBeNull();
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: "has space inside" })).toBeNull();
  });

  it("live keys only in production with RAZORPAY_LIVE=on (a laptop's `pnpm start` is production too)", () => {
    const live = { RAZORPAY_KEY_ID: "rzp_live_AbCdEf123456", RAZORPAY_KEY_SECRET: SECRET };
    expect(readRazorpayConfig({ ...live, NODE_ENV: "development", RAZORPAY_LIVE: "on" })).toBeNull();
    expect(readRazorpayConfig({ ...live, NODE_ENV: "test", RAZORPAY_LIVE: "on" })).toBeNull();
    expect(readRazorpayConfig({ ...live, RAZORPAY_LIVE: "on" })).toBeNull();
    expect(readRazorpayConfig({ ...live, NODE_ENV: "production" })).toBeNull();
    expect(readRazorpayConfig({ ...live, NODE_ENV: "production", RAZORPAY_LIVE: "yes" })).toBeNull();
    expect(readRazorpayConfig({ ...live, NODE_ENV: "production", RAZORPAY_LIVE: " on " })).toMatchObject({ mode: "live", webhookSecret: null });
    // Test keys need neither.
    expect(readRazorpayConfig({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET, NODE_ENV: "production" })).toMatchObject({ mode: "test" });
  });

  it("RAZORPAY_API_URL (the e2e fake, P7-T02): only a local http address and only with a test key", () => {
    const keys = { RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET };
    expect(readRazorpayConfig({ ...keys, RAZORPAY_API_URL: " http://127.0.0.1:3299/v1 " })?.apiBase).toBe("http://127.0.0.1:3299/v1");
    expect(readRazorpayConfig({ ...keys, RAZORPAY_API_URL: "http://localhost:3299/v1" })?.apiBase).toBe("http://localhost:3299/v1");
    for (const url of ["https://evil.example/v1", "http://10.0.0.5:3299/v1", "http://127.0.0.1.evil.example:80/v1", "http://127.0.0.1:3299/v2", "http://localhost/v1"]) {
      expect(readRazorpayConfig({ ...keys, RAZORPAY_API_URL: url })?.apiBase).toBe(RAZORPAY_API);
    }
    const live = { RAZORPAY_KEY_ID: "rzp_live_AbCdEf123456", RAZORPAY_KEY_SECRET: SECRET, NODE_ENV: "production", RAZORPAY_LIVE: "on" };
    expect(readRazorpayConfig({ ...live, RAZORPAY_API_URL: "http://127.0.0.1:3299/v1" })?.apiBase).toBe(RAZORPAY_API);
  });
});

describe("getPaymentsProvider", () => {
  it("is null when payments are off, otherwise Razorpay with the public key id", () => {
    expect(getPaymentsProvider({})).toBeNull();
    const provider = getPaymentsProvider({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET });
    expect(provider).toMatchObject({ name: "razorpay", mode: "test", keyId: KEY_ID, webhooksOn: false });
    expect(getPaymentsProvider({ RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: "hook" })?.webhooksOn).toBe(true);
  });

  it("reads the real environment by default", () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "");
    expect(getPaymentsProvider()).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe("createOrder", () => {
  it("posts the amount (paise), INR, the booking as receipt and notes, with Basic auth", async () => {
    const fetchImpl = fake(200, { id: "order_IEIaMR65cu6nz3", entity: "order", amount: 49_900, currency: "INR", status: "created" });
    const result = await createRazorpay(config, { fetchImpl }).createOrder({ bookingId: BOOKING, amountPaise: 49_900, notes: { code: "GC-1234" } });
    expect(result).toEqual({ ok: true, value: { orderId: "order_IEIaMR65cu6nz3", amountPaise: 49_900, currency: "INR" } });
    const { url, init, body } = sent(fetchImpl);
    expect(url).toBe(`${RAZORPAY_API}/orders`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from(`${KEY_ID}:${SECRET}`).toString("base64")}`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(body).toEqual({ amount: 49_900, currency: "INR", receipt: BOOKING, notes: { code: "GC-1234", booking_id: BOOKING } });
  });

  it("an AMC plan purchase's order carries its id under customer_plan_id (P9-T08)", async () => {
    const fetchImpl = fake(200, { id: "order_IEIaMR65cu6nz3", amount: 34_900, currency: "INR" });
    await createRazorpay(config, { fetchImpl }).createOrder({ bookingId: BOOKING, amountPaise: 34_900, refKey: "customer_plan_id" });
    expect(sent(fetchImpl).body).toEqual({ amount: 34_900, currency: "INR", receipt: BOOKING, notes: { customer_plan_id: BOOKING } });
  });

  it("talks to the configured API base (the e2e fake)", async () => {
    const fetchImpl = fake(200, { id: "order_IEIaMR65cu6nz3", amount: 49_900, currency: "INR" });
    await createRazorpay({ ...config, apiBase: "http://127.0.0.1:3299/v1" }, { fetchImpl }).createOrder({ bookingId: BOOKING, amountPaise: 49_900 });
    expect(sent(fetchImpl).url).toBe("http://127.0.0.1:3299/v1/orders");
  });

  it("keeps notes within Razorpay's limits (15 keys, 256 characters)", async () => {
    const fetchImpl = fake(200, { id: "order_IEIaMR65cu6nz3", amount: 100, currency: "INR" });
    const notes = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, "x".repeat(300)]));
    await createRazorpay(config, { fetchImpl }).createOrder({ bookingId: BOOKING, amountPaise: 100, notes });
    const sentNotes = sent(fetchImpl).body.notes as Record<string, string>;
    expect(Object.keys(sentNotes)).toHaveLength(15);
    expect(Object.values(sentNotes).every((v) => v.length <= 256)).toBe(true);
    expect(sentNotes.booking_id).toBe(BOOKING); // always kept
  });

  it("refuses bad bookings and amounts without calling Razorpay", async () => {
    const fetchImpl = fake(200, {});
    const provider = createRazorpay(config, { fetchImpl });
    expect(await provider.createOrder({ bookingId: "nope", amountPaise: 100 })).toEqual({ ok: false, error: "invalid_booking" });
    for (const amountPaise of [0, 99, 100.5, -100, MAX_ORDER_PAISE + 1, Number.NaN]) {
      expect(await provider.createOrder({ bookingId: BOOKING, amountPaise })).toEqual({ ok: false, error: "invalid_amount" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("an order that isn't what we asked for is refused", async () => {
    for (const body of [
      { id: "order_IEIaMR65cu6nz3", amount: 100, currency: "INR" },
      { id: "order_IEIaMR65cu6nz3", amount: 49_900, currency: "USD" },
      { id: "pay_IEIaMR65cu6nz3", amount: 49_900, currency: "INR" },
      { amount: 49_900, currency: "INR" },
    ]) {
      expect(await createRazorpay(config, { fetchImpl: fake(200, body) }).createOrder({ bookingId: BOOKING, amountPaise: 49_900 })).toEqual({ ok: false, error: "bad_response" });
    }
    expect(await createRazorpay(config, { fetchImpl: fake(200, "not json") }).createOrder({ bookingId: BOOKING, amountPaise: 49_900 })).toEqual({ ok: false, error: "bad_response" });
    expect(await createRazorpay(config, { fetchImpl: fake(200, "7") }).createOrder({ bookingId: BOOKING, amountPaise: 49_900 })).toEqual({ ok: false, error: "bad_response" });
  });

  it("HTTP errors, timeouts and network failures come back as codes", async () => {
    const order = { bookingId: BOOKING, amountPaise: 49_900 };
    const unauthorized = fake(401, { error: { code: "BAD_REQUEST_ERROR", description: "Authentication failed" } });
    expect(await createRazorpay(config, { fetchImpl: unauthorized }).createOrder(order)).toEqual({ ok: false, error: "http_401" });
    expect(await createRazorpay(config, { fetchImpl: fake(502, "<html>") }).createOrder(order)).toEqual({ ok: false, error: "http_502" });
    const timeout = vi.fn(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    expect(await createRazorpay(config, { fetchImpl: timeout }).createOrder(order)).toEqual({ ok: false, error: "timeout" });
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await createRazorpay(config, { fetchImpl: offline }).createOrder(order)).toEqual({ ok: false, error: "network" });
    const nothing = vi.fn(async () => Promise.reject(null));
    expect(await createRazorpay(config, { fetchImpl: nothing }).createOrder(order)).toEqual({ ok: false, error: "network" });
    expect(RAZORPAY_TIMEOUT_MS).toBe(15_000);
  });
});

describe("refund", () => {
  const PAY = "pay_IH4NVgf4Dreq1l";

  it("posts a normal-speed refund of the amount and reads the status", async () => {
    for (const status of ["pending", "processed", "failed"] as const) {
      const fetchImpl = fake(200, { id: "rfnd_FP8QHiV938haTz", entity: "refund", amount: 10_000, payment_id: PAY, status });
      expect(await createRazorpay(config, { fetchImpl }).refund({ paymentId: PAY, amountPaise: 10_000, notes: { reason: "cancelled" } })).toEqual({
        ok: true,
        value: { refundId: "rfnd_FP8QHiV938haTz", amountPaise: 10_000, status },
      });
      expect(sent(fetchImpl).url).toBe(`${RAZORPAY_API}/payments/${PAY}/refund`);
      expect(sent(fetchImpl).body).toEqual({ amount: 10_000, speed: "normal", notes: { reason: "cancelled" } });
    }
    const fetchImpl = fake(200, { id: "rfnd_FP8QHiV938haTz", amount: 10_000, status: "pending" });
    await createRazorpay(config, { fetchImpl }).refund({ paymentId: PAY, amountPaise: 10_000 });
    expect(sent(fetchImpl).body.notes).toEqual({});
  });

  it("refuses bad payment ids and amounts, odd answers and errors", async () => {
    const fetchImpl = fake(200, {});
    const provider = createRazorpay(config, { fetchImpl });
    expect(await provider.refund({ paymentId: "order_IH4NVgf4Dreq1l", amountPaise: 100 })).toEqual({ ok: false, error: "invalid_payment" });
    expect(await provider.refund({ paymentId: `${PAY}/../x`, amountPaise: 100 })).toEqual({ ok: false, error: "invalid_payment" });
    expect(await provider.refund({ paymentId: PAY, amountPaise: 50 })).toEqual({ ok: false, error: "invalid_amount" });
    expect(fetchImpl).not.toHaveBeenCalled();
    for (const body of [
      { id: "rfnd_FP8QHiV938haTz", amount: 9_999, status: "processed" },
      { id: "rfnd_FP8QHiV938haTz", amount: 10_000, status: "created" },
      { id: "x", amount: 10_000, status: "processed" },
      { id: 5, amount: 10_000, status: "processed" },
    ]) {
      expect(await createRazorpay(config, { fetchImpl: fake(200, body) }).refund({ paymentId: PAY, amountPaise: 10_000 })).toEqual({ ok: false, error: "bad_response" });
    }
    expect(await createRazorpay(config, { fetchImpl: fake(400, { error: { code: "BAD_REQUEST_ERROR" } }) }).refund({ paymentId: PAY, amountPaise: 10_000 })).toEqual({ ok: false, error: "http_400" });
  });
});

describe("signature checks through the provider", () => {
  const provider = createRazorpay(config, { fetchImpl: fake(200, {}) });

  it("verifyPayment needs Razorpay-shaped ids and the right signature", () => {
    const orderId = "order_IEIaMR65cu6nz3";
    const paymentId = "pay_IH4NVgf4Dreq1l";
    const signature = hmacSha256Hex(SECRET, `${orderId}|${paymentId}`);
    expect(provider.verifyPayment({ orderId, paymentId, signature })).toBe(true);
    expect(provider.verifyPayment({ orderId, paymentId, signature: hmacSha256Hex("other", `${orderId}|${paymentId}`) })).toBe(false);
    // Signed correctly, but not Razorpay ids.
    expect(provider.verifyPayment({ orderId: "x", paymentId, signature: hmacSha256Hex(SECRET, `x|${paymentId}`) })).toBe(false);
    expect(provider.verifyPayment({ orderId, paymentId: "y", signature: hmacSha256Hex(SECRET, `${orderId}|y`) })).toBe(false);
  });

  it("verifyWebhook uses the webhook secret (none set → refused)", () => {
    const body = '{"event":"payment.captured"}';
    expect(provider.verifyWebhook(body, hmacSha256Hex("hook-secret", body))).toBe(true);
    expect(provider.verifyWebhook(body, hmacSha256Hex(SECRET, body))).toBe(false);
    const noHook = createRazorpay({ ...config, webhookSecret: null });
    expect(noHook.verifyWebhook(body, hmacSha256Hex("hook-secret", body))).toBe(false);
  });
});
