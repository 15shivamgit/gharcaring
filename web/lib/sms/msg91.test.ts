import { describe, expect, it, vi } from "vitest";
import { MSG91_FLOW_URL, sendTemplate } from "./msg91";

// P6-T10 (05 §3.1): one template SMS through MSG91's Flow API; never throws.

const VARS = { code: "GC2612-00042", otp: "4821" };
const answer = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

describe("sendTemplate", () => {
  it("posts the template, the number and the variables with the auth key", async () => {
    const fetchImpl = answer(200, { type: "success", message: "3567686a6b31323334353637" });
    await expect(sendTemplate("key-1", "tpl_1", "919876543210", VARS, { fetchImpl })).resolves.toEqual({ ok: true, ref: "3567686a6b31323334353637" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(MSG91_FLOW_URL);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ authkey: "key-1", "content-type": "application/json", accept: "application/json" });
    expect(JSON.parse(init?.body as string)).toEqual({
      template_id: "tpl_1",
      short_url: "0",
      recipients: [{ mobiles: "919876543210", code: "GC2612-00042", otp: "4821" }],
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("a variable can't replace the number", async () => {
    const fetchImpl = answer(200, { type: "success", message: "x" });
    await sendTemplate("k", "t", "919876543210", { mobiles: "910000000000" }, { fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0]![1]?.body as string).recipients[0].mobiles).toBe("919876543210");
  });

  it("success without a request id", async () => {
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: answer(200, { type: "success" }) })).resolves.toEqual({ ok: true, ref: null });
  });

  it("MSG91 refusing, a server error or a body that isn't JSON → a short error code", async () => {
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: answer(200, { type: "error", message: "Invalid template" }) })).resolves.toEqual({ ok: false, error: "http_200_error" });
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: answer(401, { type: "error" }) })).resolves.toEqual({ ok: false, error: "http_401_error" });
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: answer(502, "<html>") })).resolves.toEqual({ ok: false, error: "http_502" });
  });

  it("no network or too slow", async () => {
    const offline = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: offline })).resolves.toEqual({ ok: false, error: "network" });
    const slow = vi.fn<typeof fetch>(async () => {
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(sendTemplate("k", "t", "91", VARS, { fetchImpl: slow })).resolves.toEqual({ ok: false, error: "timeout" });
  });

  it("uses the global fetch by default", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(answer(200, { type: "success", message: "r" }));
    try {
      await expect(sendTemplate("k", "t", "91", VARS)).resolves.toEqual({ ok: true, ref: "r" });
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});
