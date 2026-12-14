import { describe, expect, it } from "vitest";
import { imageDimensions } from "./dimensions";

// AC-T09: an image's size from its header (media library uploads).

const bytes = (...parts: (number[] | string)[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const riff = (chunk: string, payload: number[]) => bytes("RIFF", [0, 0, 0, 0], "WEBP", chunk, [0, 0, 0, 0], payload);
const pad = (n: number) => new Array<number>(n).fill(0);

describe("imageDimensions", () => {
  it("lossy WebP (VP8)", () => {
    // frame tag (3) · start code · 14-bit width/height
    expect(imageDimensions(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x06, 0x84, 0x03]))).toEqual({ width: 1600, height: 900 });
    expect(imageDimensions(riff("VP8 ", [0, 0, 0, 0x00, 0x01, 0x2a, 0x40, 0x06, 0x84, 0x03]))).toBeNull();
    expect(imageDimensions(riff("VP8 ", [0, 0, 0, 0x9d, 0x02, 0x2a, 0, 0, 0, 0]))).toBeNull();
    expect(imageDimensions(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2b, 0, 0, 0, 0]))).toBeNull();
    expect(imageDimensions(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0, 0, 0, 0]))).toBeNull(); // 0×0
  });

  it("lossless WebP (VP8L)", () => {
    // width-1 = 799 (14 bits), height-1 = 599 (next 14 bits)
    const bits = 799 | (599 << 14);
    expect(imageDimensions(riff("VP8L", [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff, 0, 0, 0, 0, 0]))).toEqual({ width: 800, height: 600 });
    expect(imageDimensions(riff("VP8L", [0x2e, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it("extended WebP (VP8X)", () => {
    // flags (4) · canvas width-1 (24 bits) · height-1 (24 bits)
    expect(imageDimensions(riff("VP8X", [0, 0, 0, 0, 0x3f, 0x06, 0, 0x83, 0x03, 0]))).toEqual({ width: 1600, height: 900 });
  });

  it("other or short WebP", () => {
    expect(imageDimensions(riff("ALPH", pad(10)))).toBeNull();
    expect(imageDimensions(bytes("RIFF", [0, 0, 0, 0], "WEBP", "VP8 "))).toBeNull();
  });

  it("JPEG: the first SOF after other segments, fill bytes and restart markers", () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    const sof2 = [0xff, 0xc2, 0x00, 0x11, 0x08, 0x03, 0x84, 0x06, 0x40, ...pad(12)];
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, ...app0, 0xff, 0xff, 0xd0, 0xff, 0x01, ...sof2]))).toEqual({ width: 1600, height: 900 });
  });

  it("JPEG without a usable SOF", () => {
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x08, 0, 0]))).toBeNull(); // scan data first
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9, 0, 0]))).toBeNull(); // end of image
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0x00, 0xe0, 0, 0]))).toBeNull(); // not a marker
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01, 0]))).toBeNull(); // bad length
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]))).toBeNull(); // cut short
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0]))).toBeNull(); // 0×0
    expect(imageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBeNull(); // runs out
  });

  it("PNG (IHDR)", () => {
    const ihdr = (w: number, h: number) => bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], "IHDR", [w >>> 24, (w >> 16) & 0xff, (w >> 8) & 0xff, w & 0xff, 0, 0, h >> 8, h & 0xff]);
    expect(imageDimensions(ihdr(512, 512))).toEqual({ width: 512, height: 512 });
    expect(imageDimensions(ihdr(70000, 2))).toEqual({ width: 70000, height: 2 });
    expect(imageDimensions(ihdr(0, 5))).toBeNull();
  });

  it("anything else", () => {
    expect(imageDimensions(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a]))).toBeNull();
    expect(imageDimensions(new Uint8Array())).toBeNull();
  });
});
