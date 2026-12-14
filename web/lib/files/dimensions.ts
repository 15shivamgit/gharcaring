/*
 * Width and height from an image's header (AC-T09 media library), without decoding it: WebP
 * (lossy VP8, lossless VP8L, extended VP8X), JPEG (the first SOF segment) and PNG (IHDR, the theme's
 * app icon, AC-T20). Null when the header is missing or broken.
 */

export type Dimensions = { width: number; height: number };

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export function imageDimensions(bytes: Uint8Array): Dimensions | null {
  const at = (i: number) => bytes[i] ?? 0;
  const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  const fourcc = (start: number) => String.fromCharCode(at(start), at(start + 1), at(start + 2), at(start + 3));

  if (fourcc(0) === "RIFF" && fourcc(8) === "WEBP") {
    if (bytes.length < 30) return null;
    const chunk = fourcc(12);
    if (chunk === "VP8 ") {
      if (at(23) !== 0x9d || at(24) !== 0x01 || at(25) !== 0x2a) return null;
      return size((at(26) | (at(27) << 8)) & 0x3fff, (at(28) | (at(29) << 8)) & 0x3fff);
    }
    if (chunk === "VP8L") {
      if (at(20) !== 0x2f) return null;
      const bits = at(21) | (at(22) << 8) | (at(23) << 16) | (at(24) << 24);
      return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    if (chunk === "VP8X") return size(1 + (at(24) | (at(25) << 8) | (at(26) << 16)), 1 + (at(27) | (at(28) << 8) | (at(29) << 16)));
    return null;
  }

  if (at(0) === 0x89 && fourcc(1).slice(0, 3) === "PNG" && fourcc(12) === "IHDR") {
    const u32 = (i: number) => ((at(i) << 24) | (at(i + 1) << 16) | (at(i + 2) << 8) | at(i + 3)) >>> 0;
    return size(u32(16), u32(20));
  }

  if (at(0) === 0xff && at(1) === 0xd8) {
    let i = 2;
    while (i + 3 < bytes.length) {
      if (at(i) !== 0xff) return null;
      const marker = at(i + 1);
      if (marker === 0xff) {
        i += 1; // fill byte
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2; // no length
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) return null; // end, or image data before any SOF
      if (SOF.has(marker)) return i + 8 < bytes.length ? size((at(i + 7) << 8) | at(i + 8), (at(i + 5) << 8) | at(i + 6)) : null;
      const length = (at(i + 2) << 8) | at(i + 3);
      if (length < 2) return null;
      i += 2 + length;
    }
  }
  return null;
}
