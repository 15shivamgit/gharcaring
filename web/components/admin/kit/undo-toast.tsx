"use client";

import { useEffect, useRef } from "react";
import { Undo2 } from "lucide-react";

/*
 * "Done · Undo" after a reversible action (AC-T02, 09 §5). It closes itself after `duration` ms;
 * Undo runs `onUndo` and closes it. The caller renders it while it should show and drops it in
 * `onDone`.
 */

export const UNDO_MS = 8000;

export function UndoToast({
  message,
  undoLabel,
  onUndo,
  onDone,
  duration = UNDO_MS,
}: {
  message: string;
  undoLabel: string;
  onUndo: () => void;
  onDone: () => void;
  duration?: number;
}) {
  // The latest onDone, without restarting the timer when the parent re-renders.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    const timer = setTimeout(() => done.current(), duration);
    return () => clearTimeout(timer);
  }, [duration]);

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-(--radius-lg) bg-navy-900 px-4 py-3 text-sm text-white shadow-lg"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={() => {
          onUndo();
          done.current();
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-semibold text-white underline-offset-2 hover:bg-white/10 hover:underline"
      >
        <Undo2 aria-hidden="true" className="size-4" />
        {undoLabel}
      </button>
    </div>
  );
}
