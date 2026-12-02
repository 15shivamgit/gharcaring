import { describe, expect, it } from "vitest";
import { detectImageMime } from "./sniff";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("detectImageMime", () => {
  it("recognises WebP, JPEG and PNG from their headers", () => {
    expect(detectImageMime(bytes("RIFF", [0x24, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(detectImageMime(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectImageMime(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
  });

  it("rejects everything else, whatever it claims to be", () => {
    expect(detectImageMime(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(detectImageMime(bytes("RIFF", [0, 0, 0, 0], "WAVEfmt "))).toBeNull();
    expect(detectImageMime(bytes("GIF89a"))).toBeNull();
    expect(detectImageMime(new Uint8Array())).toBeNull();
  });
});
