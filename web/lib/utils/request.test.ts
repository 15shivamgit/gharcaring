import { describe, expect, it } from "vitest";
import { clientIp, readTextCapped } from "./request";

const h = (init: Record<string, string>) => new Headers(init);

describe("clientIp", () => {
  it("takes the address the proxy added (right-most), not what the client sent", () => {
    expect(clientIp(h({ "x-forwarded-for": "1.2.3.4, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({ "x-forwarded-for": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(h({ "x-forwarded-for": "spoof, , 203.0.113.9 ,", "x-real-ip": "9.9.9.9" }))).toBe("203.0.113.9");
  });

  it("falls back to x-real-ip, then local; keys stay short", () => {
    expect(clientIp(h({ "x-real-ip": " 198.51.100.7 " }))).toBe("198.51.100.7");
    expect(clientIp(h({ "x-forwarded-for": " , " }))).toBe("local");
    expect(clientIp(h({}))).toBe("local");
    expect(clientIp(h({ "x-forwarded-for": "a".repeat(500) }))).toHaveLength(64);
  });
});

const streamOf = (...parts: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of parts) controller.enqueue(new TextEncoder().encode(p));
      controller.close();
    },
  });

const post = (body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request("http://x/api", { method: "POST", body, headers, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit);

describe("readTextCapped", () => {
  it("returns the text when it fits, also across chunks and multi-byte characters", async () => {
    expect(await readTextCapped(post('{"a":1}'), 100)).toBe('{"a":1}');
    expect(await readTextCapped(post(streamOf("नम", "स्ते")), 100)).toBe("नमस्ते");
    expect(await readTextCapped(post(null), 10)).toBe("");
  });

  it("refuses a declared length over the limit without reading", async () => {
    expect(await readTextCapped(post("x", { "content-length": "999" }), 10)).toBeNull();
  });

  it("stops reading a chunked body once it passes the limit", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    expect(await readTextCapped(post(endless), 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });

  it("still answers null when the stream refuses to be cancelled", async () => {
    const stubborn = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(64));
      },
      cancel() {
        throw new Error("can't cancel");
      },
    });
    expect(await readTextCapped(post(stubborn), 100)).toBeNull();
  });

  it("counts bytes, not characters", async () => {
    expect(await readTextCapped(post("नमस्ते"), 6)).toBeNull(); // 18 bytes in UTF-8
  });
});
