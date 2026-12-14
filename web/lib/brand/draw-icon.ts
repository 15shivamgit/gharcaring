/*
 * Browser-only (AC-T20, 09 §7.9): the app icon's 512 × 512 PNG, drawn from the chosen media
 * picture (WebP or JPEG, which the server can't redraw). The picture is fitted inside the square,
 * centred; the colour of its top-left corner becomes the maskable icon's background (transparent →
 * white). Covered by the theme e2e (jsdom has no canvas).
 */

export const ICON_SIDE = 512;

const hex = (n: number) => n.toString(16).padStart(2, "0");

export async function drawAppIcon(src: string): Promise<{ png: Blob; background: string }> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = ICON_SIDE;
  canvas.height = ICON_SIDE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  const scale = Math.min(ICON_SIDE / image.naturalWidth, ICON_SIDE / image.naturalHeight);
  const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (ICON_SIDE - w) / 2, (ICON_SIDE - h) / 2, w, h);
  const [r = 255, g = 255, b = 255, a = 0] = ctx.getImageData(1, 1, 1, 1).data;
  const background = a < 128 ? "#ffffff" : `#${hex(r)}${hex(g)}${hex(b)}`;
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!png) throw new Error("PNG encoding failed");
  return { png, background };
}
