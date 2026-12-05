"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { createJourneySender, type SendOutcome } from "@/lib/tracking/sender";
import { postJourneyFix } from "@/lib/tracking/post";
import {
  createRouteReplay,
  REPLAY_SPEEDS,
  routeDurationMs,
  type RecordedRoute,
  type ReplaySpeed,
  type RoutePosition,
  type RouteReplay,
} from "@/lib/tracking/replay";

export type SimJob = { id: string; label: string; status: BookingStatus };

const input = "h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-ink focus:border-navy-700 focus:outline-none disabled:opacity-60";

/** 125 000 ms → "2:05". */
function clock(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const answerText = (o: SendOutcome) => (o.kind === "answered" ? `answered (${o.status})` : o.kind);

/**
 * The dev GPS simulator (P5-T08, 07 §9): replays a ride as the signed-in technician's phone —
 * route replay → the partner app's sender → `POST /api/bookings/[id]/location` — so live tracking
 * can be tried on a desktop. Developer tool: English only, dev builds only.
 */
export function GpsSimulator({ jobs, route, jobsHref }: { jobs: SimJob[]; route: RecordedRoute; jobsHref: string }) {
  const [bookingId, setBookingId] = useState(jobs[0]?.id ?? "");
  const [speed, setSpeed] = useState<ReplaySpeed>(5);
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [here, setHere] = useState<RoutePosition | null>(null);
  const [sent, setSent] = useState(0);
  const [lastAnswer, setLastAnswer] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const replay = useRef<RouteReplay | null>(null);
  const resumeAt = useRef(0);
  const speedNow = useRef<number>(speed);
  const duration = routeDurationMs(route);

  useEffect(() => {
    if (!running) return;
    const sender = createJourneySender({
      post: async (payload) => {
        const outcome = await postJourneyFix(bookingId, payload);
        setSent((n) => n + 1);
        setLastAnswer(answerText(outcome));
        return outcome;
      },
      onStop: (status) => {
        setStopped(status ? `the booking is now ${status}` : "the server refused (signed out, or not your job)");
        setRunning(false);
      },
    });
    const r = createRouteReplay({
      route,
      speed: speedNow.current,
      fromMs: resumeAt.current,
      onPosition: (position, ms, at) => {
        sender.push(position);
        resumeAt.current = ms;
        setHere(at);
        setElapsedMs(ms);
      },
    });
    replay.current = r;
    return () => {
      r.stop();
      sender.stop();
      replay.current = null;
    };
  }, [running, bookingId, route]);

  function changeSpeed(n: ReplaySpeed) {
    setSpeed(n);
    speedNow.current = n;
    replay.current?.setSpeed(n);
  }

  function reset() {
    resumeAt.current = 0;
    setElapsedMs(0);
    setHere(null);
    setSent(0);
    setLastAnswer(null);
    setStopped(null);
  }

  if (jobs.length === 0) {
    return (
      <p className="text-sm" data-testid="sim-no-jobs">
        None of your jobs is on the way. Start the journey on a job first (or set its status in MySQL), close that screen, then reload.{" "}
        <Link href={jobsHref} className="font-semibold text-navy-700 underline">
          My jobs
        </Link>
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <label className="block space-y-1 text-sm font-medium">
        <span>Job</span>
        <select value={bookingId} onChange={(e) => setBookingId(e.target.value)} disabled={running} className={input}>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="space-y-1 text-sm font-medium">
        <legend>Speed</legend>
        <div className="flex gap-6">
          {REPLAY_SPEEDS.map((n) => (
            <label key={n} className="flex items-center gap-2">
              <input type="radio" name="sim-speed" checked={speed === n} onChange={() => changeSpeed(n)} />
              {n}×
            </label>
          ))}
        </div>
      </fieldset>

      <p className="text-sm text-ink-muted">
        Route: {route.name} · {clock(duration)} at 1×
      </p>

      <div className="flex gap-2">
        {running ? (
          <Button variant="outline" onClick={() => setRunning(false)}>
            Pause
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={() => {
              setStopped(null);
              setRunning(true);
            }}
          >
            {elapsedMs > 0 ? "Resume" : "Start"}
          </Button>
        )}
        <Button variant="ghost" onClick={reset} disabled={running}>
          Reset
        </Button>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="font-medium">Ride</dt>
        <dd data-testid="sim-progress">
          {clock(elapsedMs)} / {clock(duration)}
          {elapsedMs >= duration ? " · at the end, still reporting" : ""}
        </dd>
        <dt className="font-medium">Position</dt>
        <dd data-testid="sim-position">
          {here ? `${here.lat.toFixed(5)}, ${here.lng.toFixed(5)} · ${here.heading === null ? "standing" : `${Math.round(here.heading)}°`} · ${(here.speed * 3.6).toFixed(1)} km/h` : "—"}
        </dd>
        <dt className="font-medium">Sent</dt>
        <dd data-testid="sim-sent">
          {sent}
          {lastAnswer ? ` · last answer: ${lastAnswer}` : ""}
        </dd>
      </dl>

      {stopped ? (
        <p role="status" className="text-sm font-semibold text-red-600" data-testid="sim-stopped">
          Stopped: {stopped}.
        </p>
      ) : null}
    </div>
  );
}
