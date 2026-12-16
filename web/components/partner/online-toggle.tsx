"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useOffline } from "next/offline";
import type { Messages } from "@/lib/i18n/messages";
import { setOnlineAction } from "@/lib/actions/partner-app";
import { announceOnline, onOnlineChange } from "@/lib/partner/online-event";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/**
 * The big Online/Offline switch on partner home (P3-T06, FR-M-06). Optimistic: it flips at once
 * and flips back if saving fails (guides/04 §21). Taps while a save is in flight are ignored,
 * so answers can't arrive out of order. A saved change is announced to the location sender
 * (P4-T06), which in turn flips the switch off when the server says they went offline.
 */
export function OnlineToggle({ initial, t, te }: { initial: boolean; t: Messages["partner"]["home"]; te: Messages["errors"] }) {
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const hintId = useId();
  const [isOnline, setIsOnline] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const busy = useRef(false);

  useEffect(() => onOnlineChange((online) => !busy.current && setIsOnline(online)), []);

  function toggle() {
    if (busy.current) return;
    busy.current = true;
    const next = !isOnline;
    setIsOnline(next);
    setProblem(null);
    startSaving(async () => {
      try {
        const result = await setOnlineAction(next);
        if (result.ok) {
          setIsOnline(result.isOnline);
          return announceOnline(result.isOnline);
        }
        setIsOnline(!next);
        setProblem(result.code === "MECHANIC_NOT_APPROVED" ? t.notApproved : result.code in te ? te[result.code as keyof typeof te] : te.generic);
      } catch {
        setIsOnline(!next);
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        role="switch"
        aria-checked={isOnline}
        aria-label={t.switchLabel}
        aria-describedby={hintId}
        aria-busy={saving}
        disabled={!hydrated || noNetwork}
        onClick={toggle}
        data-testid="online-toggle"
        className={cn(
          "flex w-full items-center gap-4 rounded-(--radius-lg) border-2 p-5 text-left transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-navy-700",
          isOnline ? "border-green-700 bg-green-700 text-on-strong" : "border-border bg-surface text-ink",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-bold" data-testid="online-state">
            {isOnline ? t.onlineTitle : t.offlineTitle}
          </span>
          <span id={hintId} className={cn("block text-sm", isOnline ? "text-on-strong" : "text-ink-muted")}>
            {isOnline ? t.onlineHint : t.offlineHint}
          </span>
        </span>
        <span aria-hidden="true" className={cn("relative h-9 w-16 shrink-0 rounded-full transition-colors", isOnline ? "bg-white/30 dark:bg-navy-900/25" : "bg-navy-100")}>
          <span
            className={cn(
              "absolute top-1 left-1 size-7 rounded-full shadow transition-transform",
              isOnline ? "translate-x-7 bg-white dark:bg-navy-900" : "translate-x-0 bg-ink-subtle",
            )}
          />
        </span>
      </button>
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
    </div>
  );
}
