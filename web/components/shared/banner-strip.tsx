"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight, Info, Tag, TriangleAlert, X } from "lucide-react";
import type { BannerStyle, BannerView } from "@/lib/cms/banners";
import { track } from "@/lib/analytics/track";
import { cn } from "@/lib/utils/cn";

/*
 * One banner (AC-T13, 09 §7.3): the first candidate this device hasn't dismissed. × keeps its
 * `key` (id + last change) in localStorage, so an edited banner shows again. A tap on its link
 * sends `banner_clicked`. Rendered on the server with every candidate showing the first one; a
 * dismissed one is swapped right after hydration.
 */

const KEY = "gc-banners-dismissed";
const KEEP = 50;
const listeners = new Set<() => void>();

function readDismissed(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function dismiss(key: string) {
  try {
    const list = (JSON.parse(readDismissed()) as unknown[]).filter((k): k is string => typeof k === "string" && k !== key);
    localStorage.setItem(KEY, JSON.stringify([...list, key].slice(-KEEP)));
  } catch {
    // private mode: it shows again next time
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

const STYLES: Record<BannerStyle, { box: string; Icon: typeof Info; icon: string }> = {
  info: { box: "bg-navy-50 text-navy-900", Icon: Info, icon: "text-navy-700" },
  offer: { box: "bg-orange-50 text-ink", Icon: Tag, icon: "text-orange-700" },
  warning: { box: "bg-amber-100 text-amber-800", Icon: TriangleAlert, icon: "text-amber-800" },
};

export type BannerStripText = { label: string; dismiss: string };

type Props = { variant: "strip" | "card"; lang: string; t: BannerStripText; className?: string };

/**
 * How a banner looks. `preview` (the admin form) shows the link arrow but doesn't navigate, track
 * or offer ×.
 */
export function BannerBox({ banner, variant, lang, t, className, preview = false }: Props & { banner: BannerView; preview?: boolean }) {
  const { box, Icon, icon } = STYLES[banner.style];
  const text = (
    <>
      <Icon aria-hidden="true" className={cn("size-4 shrink-0", icon)} />
      <span lang={lang} className="min-w-0">
        {banner.message}
      </span>
      {banner.href ? <ChevronRight aria-hidden="true" className="size-4 shrink-0" /> : null}
    </>
  );
  const onClick = () => track("banner_clicked", { banner: banner.id, surface: banner.placement });
  const body = cn("flex min-w-0 items-center gap-2 py-2 text-sm font-semibold", variant === "strip" ? "flex-initial" : "flex-1");
  return (
    <section
      aria-label={t.label}
      className={cn("flex items-center gap-2", box, variant === "strip" ? "px-4" : "rounded-(--radius-lg) ps-4 pe-1", preview && "pe-4", className)}
      data-testid={preview ? "banner-preview" : "banner"}
      data-placement={banner.placement}
      data-style={banner.style}
    >
      <div className={cn("flex min-w-0 flex-1", variant === "strip" && "justify-center")}>
        {banner.href === null || preview ? (
          <p className={body}>{text}</p>
        ) : banner.external ? (
          <a href={banner.href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={cn(body, "hover:underline")}>
            {text}
          </a>
        ) : (
          <Link href={banner.href} onClick={onClick} className={cn(body, "hover:underline")}>
            {text}
          </Link>
        )}
      </div>
      {preview ? null : (
        <button
          type="button"
          onClick={() => dismiss(banner.key)}
          aria-label={t.dismiss}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-md opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </section>
  );
}

export function BannerStrip({ banners, ...props }: Props & { banners: BannerView[] }) {
  const stored = useSyncExternalStore(subscribe, readDismissed, () => "[]");
  let dismissed: unknown[] = [];
  try {
    dismissed = JSON.parse(stored) as unknown[];
  } catch {
    // ignore a broken value
  }
  const banner = banners.find((b) => !dismissed.includes(b.key));
  return banner ? <BannerBox banner={banner} {...props} /> : null;
}
