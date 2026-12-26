"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Clock, Loader2, RefreshCw, Search, UserCheck } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST } from "@/lib/utils/dates";
import { trackBookingAction, type TrackResult } from "@/lib/actions/track";
import type { EtaBand, PublicTracking } from "@/lib/tracking/public";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { StatusChip } from "@/components/shared/status-chip";
import { cn } from "@/lib/utils/cn";

type Problem = Exclude<TrackResult, { ok: true }>["code"] | "network";

const inputClass = "h-14 w-full rounded-[10px] border-2 bg-surface px-3 text-lg tracking-wide text-ink focus:border-navy-700";

/**
 * The public "Track booking" form and its answer (P6-T11, FR-C-27). The booking ID can come from
 * the SMS link (`?code=`); the phone number never goes in the URL. Shows only what the server
 * returns: status, day + slot, the technician's first name and an ETA band.
 */
type Props = { locale: Locale; t: Messages["track"]; status: Messages["status"]; slots: Messages["slots"] };

/** The form with the booking ID from the SMS link (`?code=`), read in the browser. */
export function TrackFormFromLink(props: Props) {
  const code = useSearchParams().get("code");
  return <TrackForm {...props} initialCode={code ?? ""} />;
}

export function TrackForm({ locale, t, status, slots, initialCode }: Props & { initialCode: string }) {
  const id = useId();
  const [code, setCode] = useState(initialCode.trim().toUpperCase().slice(0, 16));
  const [phone, setPhone] = useState("");
  const [booking, setBooking] = useState<PublicTracking | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function look(forCode: string, forPhone: string) {
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await trackBookingAction(forCode, forPhone);
        if (result.ok) setBooking(result.booking);
        else {
          setBooking(null);
          setProblem(result.code);
        }
      } catch {
        setProblem(navigator.onLine ? "UNAVAILABLE" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  const errorText = problem ? t.errors[problem] : null;
  const codeBad = problem === "INVALID_CODE";
  const phoneBad = problem === "INVALID_PHONE";

  // Laptops: before a lookup the form takes the whole row (ID | phone | button); with an answer,
  // the form and the answer sit side by side.
  return (
    <div className={cn("grid grid-cols-1 gap-6 lg:items-start", booking && "lg:grid-cols-2")}>
      <form
        noValidate
        className={cn(
          "grid grid-cols-1 gap-4 rounded-(--radius-lg) border border-border bg-surface p-4 sm:grid-cols-2 sm:items-start md:p-5",
          !booking && "lg:grid-cols-[1fr_1fr_auto]",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          look(code, phone);
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor={`${id}-code`} className="block text-sm font-semibold text-ink">
            {t.codeLabel}
          </label>
          <input
            id={`${id}-code`}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 16))}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="GC2612-00042"
            aria-invalid={codeBad || undefined}
            aria-describedby={`${id}-code-help`}
            className={cn(inputClass, "tabular-nums", codeBad ? "border-red-600" : "border-border")}
          />
          <p id={`${id}-code-help`} className="text-sm text-ink-muted">
            {t.codeHelp}
          </p>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-phone`} className="block text-sm font-semibold text-ink">
            {t.phoneLabel}
          </label>
          {/* No `name`: the number must never end up in a URL, even if the form is ever submitted natively. */}
          <input
            id={`${id}-phone`}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={14}
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
            aria-invalid={phoneBad || undefined}
            aria-describedby={`${id}-phone-help`}
            className={cn(inputClass, phoneBad ? "border-red-600" : "border-border")}
          />
          <p id={`${id}-phone-help`} className="text-sm text-ink-muted">
            {t.phoneHelp}
          </p>
        </div>
        {errorText && !booking ? <FormMessage tone="error" className="sm:col-span-2 lg:col-span-3">{errorText}</FormMessage> : null}
        {/* In the one-row form the button sits level with the boxes (below the labels), after them. */}
        <Button
          type="submit"
          variant="cta"
          size="lg"
          block
          className={cn("sm:col-span-2", !booking && "lg:col-span-1 lg:col-start-3 lg:row-start-1 lg:mt-6.5 lg:w-auto")}
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Search aria-hidden="true" />}
          {pending ? t.checking : t.submit}
        </Button>
      </form>

      {booking ? (
        <section aria-labelledby={`${id}-result`} className="space-y-4 rounded-(--radius-lg) border border-border bg-surface p-4 md:p-5" data-testid="track-result">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={`${id}-result`} className="text-lg font-bold tabular-nums">
              {fmt(t.bookingId, { code: booking.code })}
            </h2>
            <span data-testid="track-status">
              <StatusChip status={booking.status} label={status[booking.status]} />
            </span>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex gap-2">
              <Clock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
              <div>
                <dt className="text-ink-muted">{t.when}</dt>
                <dd className="font-semibold">
                  {formatDayIST(booking.date, locale)} · {slots[booking.slot]}
                </dd>
              </div>
            </div>
            <div className="flex gap-2">
              <UserCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
              <div>
                <dt className="text-ink-muted">{t.technician}</dt>
                <dd className="font-semibold" data-testid="track-technician">
                  {booking.technician ?? t.noTechnician}
                </dd>
              </div>
            </div>
            {booking.eta ? (
              <p className="rounded-md bg-blue-50 p-3 font-semibold text-blue-600" data-testid="track-eta">
                {etaText(booking.eta, t)}
              </p>
            ) : null}
          </dl>
          {problem ? <FormMessage tone="error">{errorText}</FormMessage> : null}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="outline" onClick={() => look(booking.code, phone)} disabled={pending} aria-busy={pending}>
              <RefreshCw aria-hidden="true" className={cn(pending && "animate-spin")} />
              {t.refresh}
            </Button>
            <Link href={`/${locale}/login`} className="text-sm font-semibold text-navy-700 hover:underline">
              {t.loginHint}
            </Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function etaText(eta: EtaBand, t: Messages["track"]): string {
  if (eta.kind === "soon") return t.etaSoon;
  if (eta.kind === "long") return t.etaLong;
  return fmt(t.etaBand, { from: eta.from, to: eta.to });
}
