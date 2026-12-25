"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { SLIDE_INTERVAL_MS, SLIDE_MOBILE_MAX_PX, type SlideView } from "@/lib/cms/hero-slides";
import { fmt } from "@/lib/i18n/format";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";

/*
 * The home hero's slides (AC-T18, 09 §7.3). Every slide is in the server HTML; the first one's
 * image is the page's LCP image (eager, high priority), the others are hidden and lazy, so their
 * images load only when shown. This part only switches slides: previous / next, dots and
 * Pause / Play (WCAG 2.2.2). It moves every 7 s, never with reduced motion, and waits while the
 * pointer or focus is inside.
 */

export type SlideLabels = { label: string; slide: string; previous: string; next: string; pause: string; play: string; goTo: string };

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const reducedNow = () => window.matchMedia(REDUCED).matches;
// The server never autoplays.
const reducedOnServer = () => true;

const control = "grid size-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function HeroSlides({ slides, heading, t }: { slides: SlideView[]; heading: string; t: SlideLabels }) {
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<"auto" | "play" | "pause">("auto");
  const [held, setHeld] = useState(false);
  const reduced = useSyncExternalStore(subscribe, reducedNow, reducedOnServer);
  const many = slides.length > 1;
  const playing = many && (choice === "play" || (choice === "auto" && !reduced));

  useEffect(() => {
    if (!playing || held) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % slides.length), SLIDE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [playing, held, index, slides.length]);

  const go = (to: number) => setIndex((to + slides.length) % slides.length);

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t.label}
      className="mt-5 overflow-hidden rounded-(--radius-xl) bg-linear-to-br from-navy-900 to-navy-700 dark:to-navy-100 text-white md:mt-8"
      data-section="hero"
      data-testid="hero-slides"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <h1 className="sr-only">{heading}</h1>
      <div aria-live={playing ? "off" : "polite"}>
        {slides.map((s, i) => (
          <div
            key={s.id}
            role="group"
            aria-roledescription="slide"
            aria-label={fmt(t.slide, { n: i + 1, total: slides.length })}
            hidden={i !== index}
            data-testid="hero-slide"
            data-slide={s.id}
            className="grid grid-cols-1 items-center gap-6 px-6 py-8 sm:grid-cols-[1fr_auto] md:px-10 md:py-10"
          >
            <picture className="sm:order-last">
              {s.mobile ? <source media={`(max-width: ${SLIDE_MOBILE_MAX_PX}px)`} srcSet={`/api/files/${s.mobile.id}`} width={s.mobile.width} height={s.mobile.height} /> : null}
              <img
                src={`/api/files/${s.desktop.id}`}
                alt={s.desktop.alt}
                width={s.desktop.width}
                height={s.desktop.height}
                fetchPriority={i === 0 ? "high" : "low"}
                loading={i === 0 ? "eager" : "lazy"}
                decoding={i === 0 ? "sync" : "async"}
                className="h-auto max-h-72 w-full rounded-(--radius-lg) object-cover sm:w-auto sm:max-w-96"
              />
            </picture>
            <div className="max-w-xl">
              <h2 className="text-[2rem] leading-tight font-bold tracking-tight md:text-5xl">{s.title}</h2>
              {s.subtitle ? <p className="mt-4 max-w-md text-[#d6e2f0]">{s.subtitle}</p> : null}
              {s.external ? (
                <a href={s.href} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "cta", size: "lg" }), "mt-6")}>
                  {s.cta}
                </a>
              ) : (
                <Link href={s.href} className={cn(buttonVariants({ variant: "cta", size: "lg" }), "mt-6")}>
                  {s.cta}
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
      {many ? (
        <div className="flex items-center justify-center gap-3 px-6 pb-6 md:justify-start md:px-10">
          <button type="button" className={control} aria-label={t.previous} onClick={() => go(index - 1)}>
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
          <div className="flex items-center gap-1">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={fmt(t.goTo, { n: i + 1 })}
                aria-current={i === index ? "true" : undefined}
                onClick={() => go(i)}
                className="grid size-8 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-white"
              >
                <span aria-hidden="true" className={cn("block h-2 rounded-full transition-all", i === index ? "w-6 bg-orange-500" : "w-2 bg-white/50")} />
              </button>
            ))}
          </div>
          <button type="button" className={control} aria-label={t.next} onClick={() => go(index + 1)}>
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
          <button type="button" className={control} aria-label={playing ? t.pause : t.play} onClick={() => setChoice(playing ? "pause" : "play")} data-testid="hero-play">
            {playing ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
          </button>
        </div>
      ) : null}
    </section>
  );
}
