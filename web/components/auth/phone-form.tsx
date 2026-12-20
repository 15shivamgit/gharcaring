"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LOGIN_PHONE_KEY, LOGIN_SENT_AT_KEY, sendOtp } from "@/lib/auth/client-api";
import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils/cn";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { FormMessage } from "./form-message";
import { authErrorMessage, type AuthStrings } from "./auth-errors";

const TEN_DIGITS = /^[6-9]\d{9}$/;

/** Keeps digits only; a pasted "+91 98765 43210" becomes "9876543210". */
function cleanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Step 1 (P1-T03): mobile number → Send OTP. */
export function PhoneForm({ t, locale }: { t: AuthStrings; locale: Locale }) {
  const router = useRouter();
  // Until hydrated the submit button is disabled, which also blocks Enter (HTML implicit
  // submission): otherwise the browser would submit natively and reload the page.
  const hydrated = useHydrated();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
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

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const digits = cleanPhone(inputRef.current?.value ?? "");
    if (!TEN_DIGITS.test(digits)) {
      setError(t.errors.invalidPhone);
      inputRef.current?.focus();
      return;
    }

    setPending(true);
    setError(null);
    const phone = `+91${digits}`;
    const result = await sendOtp(phone);
    if (!result.ok) {
      setPending(false);
      setError(authErrorMessage(t, result));
      inputRef.current?.focus();
      return;
    }
    try {
      sessionStorage.setItem(LOGIN_PHONE_KEY, phone);
      sessionStorage.setItem(LOGIN_SENT_AT_KEY, String(Date.now()));
    } catch {
      // Without sessionStorage the verify page sends the user back here.
    }
    router.push(`/${locale}/login/verify${window.location.search}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-sm font-semibold text-ink">
          {t.phoneLabel}
        </label>
        <div
          className={cn(
            "flex h-14 items-stretch overflow-hidden rounded-[10px] border-2 bg-surface focus-within:border-navy-700 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-700",
            error ? "border-red-600" : "border-border",
          )}
        >
          <span className="grid place-items-center border-r border-border bg-navy-50 px-3 text-base font-semibold text-navy-700">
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
            className="min-w-0 flex-1 bg-transparent px-3 text-lg tracking-wide text-ink outline-none"
          />
        </div>
        <p id={helpId} className="text-sm text-ink-muted">
          {t.phoneHelp}
        </p>
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
      </div>

      <Button type="submit" variant="cta" size="lg" block disabled={pending || !hydrated} aria-busy={pending}>
        {pending ? t.sending : t.sendOtp}
      </Button>
      <p className="text-center text-xs text-ink-muted">{t.privacyNote}</p>
    </form>
  );
}
