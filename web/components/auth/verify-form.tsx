"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { LOGIN_PHONE_KEY, LOGIN_SENT_AT_KEY, sendOtp, verifyOtp } from "@/lib/auth/client-api";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { FormMessage } from "./form-message";
import { OtpInput } from "./otp-input";
import { authErrorMessage, formatPhoneForDisplay, type AuthStrings } from "./auth-errors";

const RESEND_AFTER_S = 30;
const noopSubscribe = () => () => {};

function readStorage(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** `undefined` while server-rendering / hydrating, then the stored value or null. */
function useSessionValue(key: string): string | null | undefined {
  return useSyncExternalStore(noopSubscribe, () => readStorage(key), () => undefined);
}

type WebOtpCredential = Credential & { code?: string };

/** Step 2 (P1-T03): 6-digit OTP, resend after 30 s, change number. */
export function VerifyForm({ t, locale }: { t: AuthStrings; locale: Locale }) {
  const router = useRouter();
  const phone = useSessionValue(LOGIN_PHONE_KEY);
  const storedSentAt = Number(useSessionValue(LOGIN_SENT_AT_KEY) ?? 0);
  const [resentAt, setResentAt] = useState<number | null>(null);
  // 0 = clock not read yet. Date.now() is only read in effects/timers (prerender-safe).
  const [now, setNow] = useState(0);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  const [subtitleBefore = "", subtitleAfter = ""] = t.verifySubtitle.split("{phone}");
  const sentAt = resentAt ?? storedSentAt;
  const remaining =
    now === 0 ? RESEND_AFTER_S : Math.min(RESEND_AFTER_S, Math.max(0, RESEND_AFTER_S - Math.floor((now - sentAt) / 1000)));

  // No number in this tab (reload in a new tab, private mode): start again.
  useEffect(() => {
    if (phone === null) router.replace(`/${locale}/login${window.location.search}`);
  }, [phone, locale, router]);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  async function submit(value: string) {
    if (!phone || pending || signingIn || value.length !== 6) return;
    setPending(true);
    setError(null);
    setInfo(null);
    const result = await verifyOtp(phone, value);
    if (result.ok) {
      setSigningIn(true);
      try {
        sessionStorage.removeItem(LOGIN_PHONE_KEY);
        sessionStorage.removeItem(LOGIN_SENT_AT_KEY);
      } catch {
        // ignore
      }
      // Full navigation so the server sees the new session cookie. Staff with two-step sign-in
      // first give their authenticator code (P8-T04).
      window.location.replace(`/${locale}/login/${result.twoFactor ? "two-factor" : "continue"}${window.location.search}`);
      return;
    }
    setPending(false);
    setError(authErrorMessage(t, result));
    if (result.error !== "network") setCode("");
    inputRef.current?.focus();
  }

  // Android Chrome: read the OTP from the SMS automatically (WebOTP API).
  const onWebOtp = useEffectEvent((otp: string) => {
    setCode(otp);
    void submit(otp);
  });
  useEffect(() => {
    if (!phone || !("OTPCredential" in window)) return;
    const controller = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ["sms"] }, signal: controller.signal } as CredentialRequestOptions)
      .then((cred) => {
        const otp = (cred as WebOtpCredential | null)?.code;
        if (otp) onWebOtp(otp);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [phone]);

  async function resend() {
    if (!phone || remaining > 0 || resending) return;
    setResending(true);
    setError(null);
    setInfo(null);
    const result = await sendOtp(phone);
    setResending(false);
    if (!result.ok) {
      setError(authErrorMessage(t, result));
      return;
    }
    const at = Date.now();
    setResentAt(at);
    setNow(at);
    setCode("");
    setInfo(t.resent);
    try {
      sessionStorage.setItem(LOGIN_SENT_AT_KEY, String(at));
    } catch {
      // ignore
    }
    inputRef.current?.focus();
  }

  if (!phone) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(code);
      }}
    >
      <p className="text-ink-muted">
        {/* The number sits mid-sentence in Hindi, so split the template around {phone}. */}
        {subtitleBefore}
        <strong className="whitespace-nowrap text-ink">{formatPhoneForDisplay(phone)}</strong>
        {subtitleAfter}
      </p>

      <div className="space-y-2">
        <OtpInput
          ref={inputRef}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error) setError(null);
          }}
          onComplete={(v) => void submit(v)}
          label={t.otpLabel}
          invalid={Boolean(error)}
          disabled={pending || signingIn}
          describedBy={error ? errorId : undefined}
        />
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
        {info ? <FormMessage tone="success">{info}</FormMessage> : null}
      </div>

      <Button
        type="submit"
        variant="cta"
        size="lg"
        block
        disabled={code.length !== 6 || pending || signingIn}
        aria-busy={pending || signingIn}
      >
        {signingIn ? t.signingIn : pending ? t.verifying : t.verify}
      </Button>

      <div className="flex items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={() => router.push(`/${locale}/login${window.location.search}`)}
          className="rounded-sm px-2 py-2 font-semibold text-navy-700 hover:bg-navy-50"
        >
          {t.changeNumber}
        </button>
        {remaining > 0 ? (
          <span className="px-2 py-2 text-ink-muted" aria-live="off">
            {fmt(t.resendIn, { seconds: remaining })}
          </span>
        ) : (
          <button
            type="button"
            onClick={resend}
            disabled={resending}
            className="rounded-sm px-2 py-2 font-semibold text-navy-700 hover:bg-navy-50 disabled:opacity-50"
          >
            {t.resend}
          </button>
        )}
      </div>
    </form>
  );
}
