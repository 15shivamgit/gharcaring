"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LOGIN_EMAIL_KEY, LOGIN_METHOD_KEY, LOGIN_PHONE_KEY, LOGIN_SENT_AT_KEY, sendEmailOtp } from "@/lib/auth/client-api";
import { LOGIN_EMAIL_MAX, normaliseLoginEmail } from "@/lib/auth/email";
import type { Locale } from "@/lib/i18n/config";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { FormMessage } from "./form-message";
import { authErrorMessage, type AuthStrings } from "./auth-errors";

/** E-mail address → **Send code** (P8-T16, ADR-038). `secondary`: the Google button. */
export function EmailForm({ t, locale, secondary }: { t: AuthStrings; locale: Locale; secondary?: React.ReactNode }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const helpId = `${inputId}-help`;
  const errorId = `${inputId}-error`;

  // "Change email" comes back here: prefill the last address.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(LOGIN_EMAIL_KEY);
      if (saved && inputRef.current && !inputRef.current.value) inputRef.current.value = saved;
    } catch {
      // sessionStorage unavailable: nothing to prefill
    }
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = normaliseLoginEmail(inputRef.current?.value);
    if (!email) {
      setError(t.errors.invalidEmail);
      inputRef.current?.focus();
      return;
    }
    setPending(true);
    setError(null);
    const result = await sendEmailOtp(email, locale);
    if (!result.ok) {
      setPending(false);
      setError(authErrorMessage(t, result));
      inputRef.current?.focus();
      return;
    }
    try {
      sessionStorage.setItem(LOGIN_EMAIL_KEY, email);
      sessionStorage.setItem(LOGIN_METHOD_KEY, "email");
      sessionStorage.setItem(LOGIN_SENT_AT_KEY, String(Date.now()));
      sessionStorage.removeItem(LOGIN_PHONE_KEY);
    } catch {
      // Without sessionStorage the verify page sends the user back here.
    }
    router.push(`/${locale}/login/verify${window.location.search}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4 short:space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-sm font-semibold text-ink">
          {t.emailLabel}
        </label>
        <input
          ref={inputRef}
          id={inputId}
          // No `name`: the address never ends up in a URL, even if the form is submitted natively.
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="send"
          maxLength={LOGIN_EMAIL_MAX}
          required
          autoFocus
          placeholder="name@gmail.com"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${errorId} ${helpId}` : helpId}
          onInput={() => {
            if (error) setError(null);
          }}
          className={cn(
            "h-14 w-full rounded-md border-2 short:h-12 bg-surface px-4 text-base text-ink outline-none placeholder:text-ink-subtle focus:outline-2 focus:outline-offset-2 focus:outline-navy-700",
            error ? "border-red-600" : "border-navy-700",
          )}
        />
        <p id={helpId} className="text-sm text-ink-muted">
          {t.emailHelp}
        </p>
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
      </div>
      <Button type="submit" variant="cta" size="lg" block className="rounded-md short:h-12" disabled={pending || !hydrated} aria-busy={pending}>
        {pending ? t.sending : t.sendCode}
      </Button>
      {secondary ? <div className="grid gap-3">{secondary}</div> : null}
    </form>
  );
}
