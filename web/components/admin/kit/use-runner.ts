"use client";

import { useRef, useState, useTransition } from "react";
import type { Messages } from "@/lib/i18n/messages";

/*
 * One action at a time (AC-T05, AC-T23): the server action's error code becomes its translated text
 * (unknown codes → the generic one); a call that throws becomes "network" when offline, otherwise
 * "generic". A success hands the action's answer on.
 */

/** All the texts, or only those the page's action can need, with the two fallbacks. */
type Errors = Pick<Messages["errors"], "generic" | "network"> & Partial<Messages["errors"]>;
export type RunnerResult = { ok: true } | { ok: false; code: string };

export function errorText(code: string, te: Errors): string {
  return te[code as keyof Errors] ?? te.generic;
}

export function useRunner(te: Errors) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  function run<R extends RunnerResult>(work: () => Promise<R>, onOk: (answer: Extract<R, { ok: true }>) => void) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) onOk(result as Extract<R, { ok: true }>);
        else setError(errorText(result.code, te));
      } catch {
        setError(navigator.onLine ? te.generic : te.network);
      } finally {
        busy.current = false;
      }
    });
  }
  return { pending, error, setError, run };
}
