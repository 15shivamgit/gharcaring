"use client";

import { useState } from "react";
import { useColorMode } from "@/lib/hooks/use-color-mode";
import { STATIC_PREVIEW, staticMapSrc } from "@/lib/maps/links";
import type { LatLng } from "@/lib/maps/provider";
import { cn } from "@/lib/utils/cn";

/**
 * A small picture of a pin (P4-T09, 05 §4): the booking summary and the technician's job detail, so
 * a wrong pin is noticed before the visit. A fixed 2:1 box (nothing moves when it loads); the image
 * comes after hydration, once the colour mode is known, and only when scrolled near (lazy). A failed
 * image (maps down, offline) leaves a short note in the same box. No map library: just a PNG.
 */
export function StaticMap({ pin, alt, failed, className }: { pin: LatLng; alt: string; failed: string; className?: string }) {
  const mode = useColorMode();
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const src = mode ? staticMapSrc(pin, mode) : null;
  return (
    <div className={cn("aspect-2/1 w-full overflow-hidden rounded-md border border-border bg-navy-50", className)} data-testid="static-map">
      {src === null ? null : brokenSrc === src ? (
        <p className="grid size-full place-items-center p-3 text-center text-xs text-ink-muted" data-testid="static-map-failed">
          {failed}
        </p>
      ) : (
        // Our own session-checked PNG route: not optimisable by next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          width={STATIC_PREVIEW.w}
          height={STATIC_PREVIEW.h}
          loading="lazy"
          decoding="async"
          onError={() => setBrokenSrc(src)}
          className="size-full object-cover"
        />
      )}
    </div>
  );
}
