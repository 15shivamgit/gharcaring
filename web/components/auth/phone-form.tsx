"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LOGIN_EMAIL_KEY, LOGIN_METHOD_KEY, LOGIN_PHONE_KEY, LOGIN_SENT_AT_KEY, sendOtp, type PhoneChannel } from "@/lib/auth/client-api";
import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils/cn";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { FormMessage } from "./form-message";
import { authErrorMessage, type AuthStrings } from "./auth-errors";

const TEN_DIGITS = /^[6-9]\d{9}$/;

/** Keeps digits only; a pasted "+91 98765 43210" becomes "9876543210". */
function cleanPhone(raw: string | undefined): string {
  const digits = String(raw).replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Mobile number → **Send OTP** by SMS (P1-T03), or **WhatsApp OTP** when it is set up (P8-T16).
 * `secondary` sits next to the WhatsApp button (the Google button on the sign-in screen).
 */
export function PhoneForm({
  t,
  locale,
  whatsapp = false,
  help,
  secondary,
}: {
  t: AuthStrings;
  locale: Locale;
  whatsapp?: boolean;
  /** Line under the field; defaults to "New to GharCare? …". */
  help?: string;
  secondary?: React.ReactNode;
}) {
  const router = useRouter();
  // Until hydrated the submit button is disabled, which also blocks Enter (HTML implicit
  // submission): otherwise the browser would submit natively and reload the page.
  const hydrated = useHydrated();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PhoneChannel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const helpId = `${inputId}-help`;
  const errorId = `${inputId}-error`;

  // "Change number" comes back here: prefill the last number (uncontrolled input, no re-render).
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(LOGIN_PHONE_KEY);
      if (saved && inputRef.current && !inputRef.current.value) {
        inputRef.current.value = saved.replace(/^\+91/, "");
      }
    } catch {
      // sessionStorage unavailable (private mode): nothing to prefill
    }
  }, []);

  async function send(channel: PhoneChannel) {
    if (pending) return;
    const digits = cleanPhone(inputRef.current?.value);
    if (!TEN_DIGITS.test(digits)) {
      setError(t.errors.invalidPhone);
      inputRef.current?.focus();
      return;
    }

    setPending(channel);
    setError(null);
    const phone = `+91${digits}`;
    const result = await sendOtp(phone, channel);
    if (!result.ok) {
      setPending(null);
      setError(authErrorMessage(t, result));
      inputRef.current?.focus();
      return;
    }
    try {
      sessionStorage.setItem(LOGIN_PHONE_KEY, phone);
      sessionStorage.setItem(LOGIN_METHOD_KEY, channel);
      sessionStorage.setItem(LOGIN_SENT_AT_KEY, String(Date.now()));
      sessionStorage.removeItem(LOGIN_EMAIL_KEY);
    } catch {
      // Without sessionStorage the verify page sends the user back here.
    }
    router.push(`/${locale}/login/verify${window.location.search}`);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send("sms");
      }}
      noValidate
      className="space-y-4 short:space-y-3"
    >
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-sm font-semibold text-ink">
          {t.phoneLabel}
        </label>
        <div
          className={cn(
            "flex h-14 items-stretch overflow-hidden short:h-12 rounded-md border-2 bg-surface focus-within:border-navy-700 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-700",
            error ? "border-red-600" : "border-navy-700",
          )}
        >
          <span className="grid place-items-center border-r border-border bg-canvas px-4 font-mono text-base font-semibold text-ink tabular-nums">
            {t.countryCode}
          </span>
          <input
            ref={inputRef}
            id={inputId}
            // No `name`: the number must never end up in a URL (history, server logs) even if the
            // form is ever submitted natively.
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            enterKeyHint="send"
            maxLength={14}
            required
            autoFocus
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${errorId} ${helpId}` : helpId}
            onInput={(e) => {
              const el = e.currentTarget;
              const cleaned = cleanPhone(el.value);
              if (cleaned !== el.value) el.value = cleaned;
              if (error) setError(null);
            }}
            className="min-w-0 flex-1 bg-transparent px-4 font-mono text-lg tracking-wide text-ink tabular-nums outline-none"
          />
        </div>
        <p id={helpId} className="text-sm text-ink-muted">
          {help ?? t.phoneHelp}
        </p>
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
      </div>

      <Button type="submit" variant="cta" size="lg" block className="rounded-md short:h-12" disabled={pending !== null || !hydrated} aria-busy={pending === "sms"}>
        {pending === "sms" ? t.sending : t.sendOtp}
      </Button>
      {secondary || whatsapp ? (
        <div className="grid gap-3 sm:grid-cols-2 sm:[&>*:only-child]:col-span-2">
          {secondary}
          {whatsapp ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-md text-ink"
              disabled={pending !== null || !hydrated}
              aria-busy={pending === "whatsapp"}
              onClick={() => void send("whatsapp")}
            >
              <MessageCircle aria-hidden="true" className="text-green-700" />
              {pending === "whatsapp" ? t.sending : t.whatsappOtp}
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
