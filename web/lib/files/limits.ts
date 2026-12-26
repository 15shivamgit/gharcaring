import type { ImageMime } from "./sniff";

/**
 * Avatar rules (P1-T06). The browser crops to a square and compresses (lib/files/compress.ts);
 * the server re-checks type and size. JPEG is accepted because Safari can't encode WebP.
 */
export const AVATAR_MAX_BYTES = 100_000;
export const AVATAR_SIDE_PX = 512;
export const AVATAR_MIMES: readonly ImageMime[] = ["image/webp", "image/jpeg"];

/** Largest original photo the picker accepts before compressing (phone cameras: 3–12 MB). */
export const PICKER_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Booking problem photos (P2-T05, FR-C-07): up to 3 per booking, resized in the browser to a
 * longest side of 1600 px and encoded as WebP (JPEG on Safari) ≤ 400 KB. Uploaded after the
 * booking exists (P2-T06) to `booking-photos/<booking id>/` (03-data-model §6).
 */
export const MAX_BOOKING_PHOTOS = 3;
export const BOOKING_PHOTO_MAX_BYTES = 400_000;
export const BOOKING_PHOTO_SIDE_PX = 1600;
export const BOOKING_PHOTO_MIMES: readonly ImageMime[] = ["image/webp", "image/jpeg"];

/**
 * Chat photos (P9-T12, 06 §19.4): compressed in the browser like booking photos (`preparePhoto`:
 * longest side 1600 px, WebP/JPEG ≤ 400 KB). The server re-checks type, size and both sides from the
 * header, so a crafted file can't make the other side's phone decode a huge picture.
 */
export const CHAT_PHOTO_MAX_BYTES = BOOKING_PHOTO_MAX_BYTES;
export const CHAT_PHOTO_SIDE_PX = BOOKING_PHOTO_SIDE_PX;
export const CHAT_PHOTO_MIMES = BOOKING_PHOTO_MIMES;

/**
 * Technician onboarding documents (P3-T01/T03, FR-M-02): ID photos and selfie, compressed in the
 * browser like booking photos (1600 px, WebP/JPEG ≤ 400 KB) — enough to read a name on an ID.
 * Stored privately under `mechanic-docs/<mechanic id>/`.
 */
export const MECHANIC_DOC_MAX_BYTES = 400_000;
export const MECHANIC_DOC_MIMES: readonly ImageMime[] = ["image/webp", "image/jpeg"];

/**
 * Site images (AC-T09, 09 §7.1): prepared in the browser like booking photos (longest side
 * 1600 px, WebP/JPEG) but ≤ 300 KB, so public pages stay light. The server checks type, size and
 * the dimensions in the header.
 */
export const MEDIA_MAX_BYTES = 300_000;
export const MEDIA_SIDE_PX = 1600;
export const MEDIA_MIMES: readonly ImageMime[] = ["image/webp", "image/jpeg"];
