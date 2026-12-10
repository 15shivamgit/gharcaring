"use client";

import { useId, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, PauseCircle, PlayCircle } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { PAUSE_LENGTHS, type PauseLength } from "@/lib/partners/performance";
import { endPausePartnerAction, pausePartnerAction, warnPartnerAction } from "@/lib/actions/admin-partners";
import { useRunner } from "@/components/admin/kit/use-runner";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

type SheetName = "warn" | "pause" | "end";
type Done = "doneWarned" | "donePaused" | "doneUnpaused";

const fieldClass = "w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none";

/**
 * Quality actions on an approved partner (AC-T06, 09 §6.3): a warning they see in the app, a pause
 * from new offers (4 h – 7 days) and ending it early. Suspend stays in the partner actions card.
 * The services check `partner.suspend` and the city again; success refreshes the page.
 */
export function QualityActions({
  mechanicId,
  name,
  pausedUntil,
  locale,
  t,
  te,
}: {
  mechanicId: string;
  name: string;
  /** Paused from new offers until then; null when not paused now. */
  pausedUntil: Date | null;
  locale: Locale;
  t: Messages["admin"]["quality"];
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const id = useId();
  const { pending, error, setError, run } = useRunner(te);
  const [open, setOpen] = useState<SheetName | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [reason, setReason] = useState("");
  const [length, setLength] = useState<PauseLength>("1d");

  function show(which: SheetName) {
    setError(null);
    setDone(null);
    setReason("");
    setLength("1d");
    setOpen(which);
  }

  function submit(work: () => ReturnType<typeof warnPartnerAction>, success: Done, needsReason: boolean) {
    if (needsReason && reason.trim().length < 5) return setError(t.reasonNeeded);
    run(work, () => {
      setOpen(null);
      setDone(success);
    });
  }

  const busy = pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null;
  // Only in the open sheet: the closed ones stay in the DOM.
  const message = (sheet: SheetName) => (open === sheet && error ? <FormMessage tone="error">{error}</FormMessage> : null);
  const reasonField = (sheet: SheetName, label: string) => (
    <div className="space-y-1">
      <label htmlFor={`${id}-${sheet}-reason`} className="text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={`${id}-${sheet}-reason`}
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setError(null);
        }}
        className={fieldClass}
      />
    </div>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="quality-actions">
      <h2 id={`${id}-title`} className="font-semibold">
        {t.actionsTitle}
      </h2>
      <p className={pausedUntil ? "text-sm font-semibold text-amber-800" : "text-sm text-ink-muted"} data-testid="pause-state">
        {pausedUntil ? fmt(t.pausedUntil, { time: formatDateTimeIST(pausedUntil, locale) }) : t.notPaused}
      </p>

      {done ? (
        <p role="status" className="flex items-start gap-2 rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t[done]}
        </p>
      ) : null}

      <div className="flex flex-col gap-2">
        <Button variant="outline" onClick={() => show("warn")} disabled={!hydrated} block>
          <AlertTriangle aria-hidden="true" />
          {t.warn}
        </Button>
        {pausedUntil ? (
          <Button variant="outline" onClick={() => show("end")} disabled={!hydrated} block>
            <PlayCircle aria-hidden="true" />
            {t.endPause}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => show("pause")} disabled={!hydrated} block className="text-amber-800">
            <PauseCircle aria-hidden="true" />
            {t.pause}
          </Button>
        )}
      </div>

      <Sheet open={open === "warn"} onClose={() => setOpen(null)} title={t.warnTitle} closeLabel={t.close}>
        <p className="text-sm">{fmt(t.warnBody, { name })}</p>
        {reasonField("warn", t.warnLabel)}
        {message("warn")}
        <Button block disabled={pending} onClick={() => submit(() => warnPartnerAction(mechanicId, reason.trim()), "doneWarned", true)}>
          {busy}
          {t.warnConfirm}
        </Button>
      </Sheet>

      <Sheet open={open === "pause"} onClose={() => setOpen(null)} title={t.pauseTitle} closeLabel={t.close}>
        <p className="text-sm">{fmt(t.pauseBody, { name })}</p>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">{t.lengthLabel}</legend>
          <div className="grid grid-cols-2 gap-2">
            {PAUSE_LENGTHS.map((l) => (
              <label key={l} className="flex cursor-pointer items-center gap-2 rounded-md border border-border p-3 text-sm has-checked:border-navy-700 has-checked:bg-navy-50">
                <input type="radio" name={`${id}-length`} value={l} checked={length === l} onChange={() => setLength(l)} className="size-5 accent-navy-700" />
                {t.lengths[l]}
              </label>
            ))}
          </div>
        </fieldset>
        {reasonField("pause", t.reasonLabel)}
        {message("pause")}
        <Button block variant="danger" disabled={pending} onClick={() => submit(() => pausePartnerAction(mechanicId, length, reason.trim()), "donePaused", true)}>
          {busy}
          {t.pauseConfirm}
        </Button>
      </Sheet>

      <Sheet open={open === "end"} onClose={() => setOpen(null)} title={t.endPauseTitle} closeLabel={t.close}>
        <p className="text-sm">{fmt(t.endPauseBody, { name })}</p>
        {message("end")}
        <Button block disabled={pending} onClick={() => submit(() => endPausePartnerAction(mechanicId), "doneUnpaused", false)}>
          {busy}
          {t.endPauseConfirm}
        </Button>
      </Sheet>
    </section>
  );
}
