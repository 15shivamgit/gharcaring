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
