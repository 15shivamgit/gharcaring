"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Loader2, PauseCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { acknowledgeWarningAction } from "@/lib/actions/partner-app";
import { formatDateIST, formatDateTimeIST } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/**
 * Quality notices on partner home (AC-T06, 09 §6.3): the latest warning from GharCare until they
 * tap "I understand", and a pause from new offers while it lasts.
 */
export function QualityNotice({
  warning,
  pausedUntil,
  locale,
  t,
  te,
}: {
  warning: { id: string; reason: string | null; createdAt: Date } | null;
  pausedUntil: Date | null;
  locale: Locale;
  t: Messages["partner"]["home"]["quality"];
  te: Messages["errors"];
}) {
  const [pending, startTransition] = useTransition();
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function understand(id: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await acknowledgeWarningAction(id);
        if (result.ok) setHidden(true);
        else setError(result.code in te ? te[result.code as keyof Messages["errors"]] : te.generic);
      } catch {
        setError(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  if ((!warning || hidden) && !pausedUntil) return null;
  return (
    <div className="space-y-3">
      {warning && !hidden ? (
        <section role="alert" className="space-y-2 rounded-(--radius-lg) border-2 border-amber-800 bg-amber-100 p-4 text-amber-800" data-testid="quality-warning">
          <h2 className="flex items-center gap-2 font-bold">
            <AlertTriangle aria-hidden="true" className="size-5 shrink-0" />
            {t.warningTitle}
          </h2>
          {warning.reason ? <p className="whitespace-pre-line text-ink">{warning.reason}</p> : null}
          <p className="text-xs">{fmt(t.warningOn, { date: formatDateIST(warning.createdAt, locale) })}</p>
          {error ? <FormMessage tone="error">{error}</FormMessage> : null}
          <Button size="sm" disabled={pending} onClick={() => understand(warning.id)}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t.understand}
          </Button>
        </section>
      ) : null}
      {pausedUntil ? (
        <section className="space-y-1 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="quality-paused">
          <h2 className="flex items-center gap-2 font-bold text-amber-800">
            <PauseCircle aria-hidden="true" className="size-5 shrink-0" />
            {t.pausedTitle}
          </h2>
          <p className="text-sm">{fmt(t.pausedBody, { time: formatDateTimeIST(pausedUntil, locale) })}</p>
        </section>
      ) : null}
    </div>
  );
}
