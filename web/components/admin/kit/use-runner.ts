"use client";

import { useRef, useState, useTransition } from "react";
import type { Messages } from "@/lib/i18n/messages";

/*
 * One staff action at a time (AC-T05, AC-T23): the server action's error code becomes its
 * translated text (unknown codes → the generic one); a call that throws becomes "network" when
 * offline, otherwise "generic".
 */

type Errors = Messages["errors"];
export type RunnerResult = { ok: true } | { ok: false; code: string };

export function errorText(code: string, te: Errors): string {
  return code in te ? te[code as keyof Errors] : te.generic;
}

export function useRunner(te: Errors) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  function run(work: () => Promise<RunnerResult>, onOk: () => void) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.ok) onOk();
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
