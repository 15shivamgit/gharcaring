"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { verifyTwoFactor, type TwoFactorErrorKey } from "@/lib/auth/client-api";
import { cleanCode } from "@/lib/auth/mfa-rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils/cn";
import { FormMessage } from "./form-message";
import { OtpInput } from "./otp-input";
import type { AuthStrings } from "./auth-errors";

type MfaStrings = AuthStrings["mfa"];

/**
 * Staff two-step sign-in (P8-T04, guides/05 §4.1): after the phone OTP, the 6-digit code from the
 * authenticator app or one backup code. The challenge lives in a 10-minute cookie; when it has
 * ended (expired, 5 wrong codes) the only way on is a new sign-in.
 */
export function TwoFactorForm({ t, locale }: { t: MfaStrings; locale: Locale }) {
  const hydrated = useHydrated();
  const [mode, setMode] = useState<"totp" | "backup">("totp");
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState("");
  const [pending, setPending] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<TwoFactorErrorKey | null>(null);
  const totpRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const backupId = useId();
  const backupHelpId = useId();
  // Back to the code box after a wrong code, once it is enabled again.
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus) (mode === "totp" ? totpRef : backupRef).current?.focus();
  }, [refocus, mode]);

  const value = cleanCode(mode === "totp" ? code : backup, mode);
  const ended = error === "restart" || error === "locked";
  const busy = pending || signingIn;

  async function submit(raw: string) {
    const cleaned = cleanCode(raw, mode);
    if (!cleaned || busy || ended) return;
    setPending(true);
    setError(null);
    const result = await verifyTwoFactor(mode, cleaned);
    if (result.ok) {
      setSigningIn(true);
      // Full navigation so the server sees the new session cookie.
      window.location.replace(`/${locale}/login/continue${window.location.search}`);
      return;
    }
    setPending(false);
    setError(result.error);
    if (result.error === "invalidCode") {
      if (mode === "totp") setCode("");
      setRefocus((n) => n + 1);
    }
  }

  function switchMode() {
    setMode((m) => (m === "totp" ? "backup" : "totp"));
    setError(null);
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(mode === "totp" ? code : backup);
      }}
    >
      <fieldset disabled={!hydrated} className="space-y-2">
        {mode === "totp" ? (
          <OtpInput
            ref={totpRef}
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error && !ended) setError(null);
            }}
            onComplete={(v) => void submit(v)}
            label={t.codeLabel}
            invalid={Boolean(error)}
            disabled={busy || ended}
            describedBy={error ? errorId : undefined}
          />
        ) : (
          <div className="space-y-1.5">
            <label htmlFor={backupId} className="block text-sm font-semibold text-ink">
              {t.backupLabel}
            </label>
            <input
              ref={backupRef}
              id={backupId}
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={32}
              autoFocus
              value={backup}
              disabled={busy || ended}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${errorId} ${backupHelpId}` : backupHelpId}
              onChange={(e) => {
                setBackup(e.target.value);
                if (error && !ended) setError(null);
              }}
              className={cn(
                "h-14 w-full rounded-[10px] border-2 bg-surface px-3 font-mono text-lg tracking-wide text-ink outline-none focus:border-navy-700",
                error ? "border-red-600" : "border-border",
              )}
            />
            <p id={backupHelpId} className="text-sm text-ink-muted">
              {t.backupHelp}
            </p>
          </div>
        )}
        {error ? (
          <FormMessage id={errorId} tone="error">
            {t.errors[error]}
          </FormMessage>
        ) : null}
      </fieldset>

      {ended ? (
        <Link href={`/${locale}/login`} className={buttonVariants({ variant: "cta", size: "lg", block: true })}>
          {t.startAgain}
        </Link>
      ) : (
        <Button type="submit" variant="cta" size="lg" block disabled={!hydrated || !value || busy} aria-busy={busy}>
          {signingIn ? t.signingIn : pending ? t.verifying : t.verify}
        </Button>
      )}

      {ended ? null : (
        <button
          type="button"
          onClick={switchMode}
          disabled={!hydrated || busy}
          className="text-sm font-semibold text-navy-700 underline underline-offset-2 disabled:opacity-60"
        >
          {mode === "totp" ? t.useBackup : t.useApp}
        </button>
      )}
    </form>
  );
}
