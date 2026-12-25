"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronRight, Pause, Play } from "lucide-react";
import { ANNOUNCE_INTERVAL_MS, type AnnouncementLineView } from "@/lib/cms/announcement-view";

/*
 * The announcement bar's lines (AC-T22, 09 §7.13). Every line is in the server HTML, stacked in one
 * grid cell, so the strip is as tall as its tallest line from the first paint (no layout shift);
 * the others are invisible and hidden from screen readers. The next line comes every 6 s, never
 * with reduced motion (then "Next" instead), held while the pointer or focus is inside, with
 * Pause / Play (WCAG 2.2.2).
 */

export type AnnouncementText = { label: string; pause: string; play: string; next: string };

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribe(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const reducedNow = () => window.matchMedia(REDUCED).matches;
// The server never moves.
const reducedOnServer = () => true;

const control = "grid size-7 shrink-0 place-items-center rounded-full hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white";

export function AnnouncementRotator({ lines, t }: { lines: AnnouncementLineView[]; t: AnnouncementText }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const reduced = useSyncExternalStore(subscribe, reducedNow, reducedOnServer);
  const many = lines.length > 1;
  const moving = many && !reduced && !paused;

  useEffect(() => {
    if (!moving || held) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % lines.length), ANNOUNCE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [moving, held, index, lines.length]);

  return (
    <section
      aria-label={t.label}
      data-testid="announcement-bar"
      className="bg-navy-900 text-sm text-white"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 md:px-6">
        <div className="grid flex-1 text-center" aria-live={moving ? "off" : "polite"}>
          {lines.map((line, i) => {
            const shown = i === index;
            const body = (
              <>
                {line.text}
                {line.href ? <ChevronRight aria-hidden="true" className="ml-0.5 inline size-4 align-[-3px]" /> : null}
              </>
            );
            const box = `col-start-1 row-start-1 self-center transition-opacity duration-300 motion-reduce:transition-none ${shown ? "opacity-100" : "invisible opacity-0"}`;
            return (
              <p key={line.key} className={box} aria-hidden={!shown} data-testid="announcement-line" data-shown={shown}>
                {line.href ? (
                  line.external ? (
                    <a href={line.href} target="_blank" rel="noopener noreferrer" tabIndex={shown ? undefined : -1} className="underline-offset-2 hover:underline">
                      {body}
                    </a>
                  ) : (
                    <Link href={line.href} tabIndex={shown ? undefined : -1} className="underline-offset-2 hover:underline">
                      {body}
                    </Link>
                  )
                ) : (
                  body
                )}
              </p>
            );
          })}
        </div>
        {many && reduced ? (
          <button type="button" className={control} aria-label={t.next} onClick={() => setIndex((i) => (i + 1) % lines.length)}>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        ) : null}
        {many && !reduced ? (
          <button type="button" className={control} aria-label={paused ? t.play : t.pause} onClick={() => setPaused((p) => !p)}>
            {paused ? <Play aria-hidden="true" className="size-3.5" /> : <Pause aria-hidden="true" className="size-3.5" />}
          </button>
        ) : null}
      </div>
    </section>
  );
}
