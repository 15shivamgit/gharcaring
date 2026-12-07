"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/*
 * A small JSON value in localStorage, shared by every component that reads the same key and kept
 * in step across tabs (AC-T02: column chooser, saved views). Storage failures (private mode, full)
 * leave the fallback. The server and the first render see the fallback, so hydration matches.
 */

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function useStored<T>(key: string, parse: (value: unknown) => T): [T, (next: T) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
  const value = useMemo(() => {
    try {
      return parse(raw === null ? null : JSON.parse(raw));
    } catch {
      return parse(null);
    }
  }, [raw, parse]);
  const write = useCallback(
    (next: T) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage unavailable or full: nothing is kept, the old value stays.
      }
      for (const listener of listeners) listener();
    },
    [key],
  );
  return [value, write];
}

/** `parse` for a list of strings. */
export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
