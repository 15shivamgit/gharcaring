import { AVATAR_MAX_BYTES, AVATAR_SIDE_PX, BOOKING_PHOTO_MAX_BYTES, BOOKING_PHOTO_SIDE_PX } from "./limits";

/*
 * Browser-only image preparation (03-data-model §6): centre-crop to a square, scale down,
 * encode as WebP (JPEG where the browser can't encode WebP, e.g. Safari) and step the quality
 * down until the file fits. The server re-checks type and size.
 */

const QUALITIES = [0.85, 0.75, 0.6, 0.45];
const SIDES = [AVATAR_SIDE_PX, 384, 256];
const TYPES = ["image/webp", "image/jpeg"] as const;

export class ImageTooLargeError extends Error {}

export async function prepareAvatar(file: Blob, maxBytes = AVATAR_MAX_BYTES): Promise<Blob> {
  const source = await decode(file);
  try {
    const side = Math.min(source.width, source.height);
    const sx = (source.width - side) / 2;
    const sy = (source.height - side) / 2;

    for (const target of SIDES) {
      const out = Math.min(target, side);
      const canvas = document.createElement("canvas");
      canvas.width = out;
      canvas.height = out;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#ffffff"; // transparent PNGs → white, not black, in JPEG
      ctx.fillRect(0, 0, out, out);
      ctx.drawImage(source.image, sx, sy, side, side, 0, 0, out, out);

      for (const type of TYPES) {
        for (const quality of QUALITIES) {
          const blob = await toBlob(canvas, type, quality);
          if (!blob || blob.type !== type) break; // encoder not supported → try the next type
          if (blob.size <= maxBytes) return blob;
        }
      }
    }
    throw new ImageTooLargeError();
  } finally {
    source.close();
  }
}

const PHOTO_SIDES = [BOOKING_PHOTO_SIDE_PX, 1280, 1024, 800];

/**
 * Booking photo (P2-T05): keep the whole picture (no crop), longest side ≤ 1600 px, then step
 * size and quality down until it fits `maxBytes` (≤ 400 KB).
 */
export async function preparePhoto(file: Blob, maxBytes = BOOKING_PHOTO_MAX_BYTES): Promise<Blob> {
  const source = await decode(file);
  try {
    const longest = Math.max(source.width, source.height);
    for (const target of PHOTO_SIDES) {
      const scale = Math.min(1, target / longest);
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source.image, 0, 0, width, height);

      for (const type of TYPES) {
        for (const quality of QUALITIES) {
          const blob = await toBlob(canvas, type, quality);
          if (!blob || blob.type !== type) break;
          if (blob.size <= maxBytes) return blob;
        }
      }
    }
    throw new ImageTooLargeError();
  } finally {
    source.close();
  }
}

type Decoded = { image: CanvasImageSource; width: number; height: number; close: () => void };

/** `createImageBitmap` applies the photo's EXIF rotation; `<img>` is the fallback. */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // fall through
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}
