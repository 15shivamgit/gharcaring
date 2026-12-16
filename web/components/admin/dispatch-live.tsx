"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useStored } from "@/lib/admin/use-stored";
import { fmt } from "@/lib/i18n/format";
import { waitedFor } from "@/lib/utils/durations";
import { cn } from "@/lib/utils/cn";

/*
 * The dispatch queue's live bits (AC-T04, 09 §6.1). The page re-renders on the server every 10 s;
 * between renders these tick on their own. Each is given a time measured on the server and is
 * remounted (`key`) on every render, so the server HTML and the first client render agree and the
 * phone's clock never matters.
 */

/** Milliseconds since this component mounted, moving once a second. */
function useElapsed(): number {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - start), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return elapsed;
}

type Durations = { durMinutes: string; durHours: string; durDays: string };

/** "Waiting 12 min", counting up from `ms`. */
export function Waited({ ms, label, t }: { ms: number; label: string; t: Durations }) {
  const elapsed = useElapsed();
  return <>{fmt(label, { duration: waitedFor(ms + elapsed, t) })}</>;
}

/** "0:45 left", counting down from `ms`; `ended` once it reaches zero. */
export function Countdown({ ms, label, ended }: { ms: number; label: string; ended: string }) {
  const left = Math.max(0, ms - useElapsed());
  if (left <= 0) return <>{ended}</>;
  const seconds = Math.ceil(left / 1000);
  return <>{fmt(label, { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` })}</>;
}

/** "Updated 4 s ago" since the last server render. */
export function UpdatedAgo({ label }: { label: string }) {
  const seconds = Math.floor(useElapsed() / 1000);
  return (
    <span aria-live="off" className="tabular-nums">
      {fmt(label, { n: seconds })}
    </span>
  );
}

type AudioCtor = typeof AudioContext;

function audioContext(existing: AudioContext | null): AudioContext | null {
  if (existing) return existing;
  const Ctor: AudioCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/** A short two-tone beep (no sound file to download). */
function beep(ctx: AudioContext) {
  void ctx.resume();
  [880, 660].forEach((frequency, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ctx.destination);
    const at = ctx.currentTime + i * 0.18;
    osc.start(at);
    osc.stop(at + 0.15);
  });
}

const parseOn = (value: unknown) => value === true;
export const SOUND_KEY = "gc-dispatch-sound";

/**
 * The Sound switch (kept on this device, off by default): beeps when a booking id appears in
 * `ids` that the last render didn't have. Switching it on beeps once, so staff know it works —
 * and the click lets the browser play sound later.
 */
export function DispatchSound({ ids, label }: { ids: readonly string[]; label: string }) {
  const [on, setOn] = useStored(SOUND_KEY, parseOn);
  const ctx = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const joined = ids.join(",");

  useEffect(() => {
    const now = new Set(joined ? joined.split(",") : []);
    const before = seen.current;
    seen.current = now;
    if (!on || !before) return;
    if ([...now].some((id) => !before.has(id))) {
      ctx.current = audioContext(ctx.current);
      if (ctx.current) beep(ctx.current);
    }
  }, [joined, on]);

  function toggle() {
    const next = !on;
    setOn(next);
    if (next) {
      ctx.current = audioContext(ctx.current);
      if (ctx.current) beep(ctx.current);
    }
  }

  const Icon = on ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={toggle}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-full border px-3 text-sm font-semibold",
        on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink-muted hover:bg-navy-50",
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      {label}
    </button>
  );
}
