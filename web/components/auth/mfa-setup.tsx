"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmStaffMfaAction, startStaffMfaAction, type MfaErrorCode } from "@/lib/actions/staff-mfa";
import { cleanCode } from "@/lib/auth/mfa-rules";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { Locale } from "@/lib/i18n/config";
import { FormMessage } from "./form-message";
import { OtpInput } from "./otp-input";
import type { AuthStrings } from "./auth-errors";

type MfaStrings = AuthStrings["mfa"];
type Enrolment = { key: string; uri: string; backupCodes: string[] };

function errorText(t: MfaStrings, code: MfaErrorCode): string {
  switch (code) {
    case "MFA_CODE_INVALID":
      return t.errors.invalidCode;
    case "MFA_RESTART":
      return t.errors.setupRestart;
    case "UNAUTHENTICATED":
    case "NOT_ALLOWED":
      return t.errors.notAllowed;
    default:
      return t.errors.failed;
  }
}

function CopyButton({ text, label, copiedLabel }: { text: string; label: string; copiedLabel: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </Button>
  );
}

/**
 * Setting up staff two-step sign-in (P8-T04, guides/05 §4.1): a new authenticator key (as text and
 * an otpauth:// link), the 10 backup codes shown once, then the first code turns it on. Running
 * "Set up now" again before confirming replaces the key and codes.
 */
export function MfaSetup({ t, locale }: { t: MfaStrings; locale: Locale }) {
  const hydrated = useHydrated();
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [saved, setSaved] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"start" | "confirm" | "done" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const savedId = useId();
  // Back to the code box after a wrong code, once it is enabled again.
  const [refocus, setRefocus] = useState(0);
  useEffect(() => {
    if (refocus) inputRef.current?.focus();
  }, [refocus]);

  async function start() {
    setPending("start");
    setError(null);
    const result = await startStaffMfaAction().catch(() => ({ ok: false as const, code: "generic" as const }));
    setPending(null);
    if (!result.ok) {
      setError(errorText(t, result.code));
      return;
    }
    setEnrolment({ key: result.key, uri: result.uri, backupCodes: result.backupCodes });
    setSaved(false);
    setCode("");
  }

  async function confirm(value: string) {
    const cleaned = cleanCode(value, "totp");
    if (!cleaned || !saved || pending) return;
    setPending("confirm");
    setError(null);
    const result = await confirmStaffMfaAction(cleaned).catch(() => ({ ok: false as const, code: "generic" as const }));
    if (result.ok) {
      setPending("done");
      window.location.replace(`/${locale}/login/continue${window.location.search}`);
      return;
    }
    setPending(null);
    setError(errorText(t, result.code));
    if (result.code === "MFA_RESTART") {
      setEnrolment(null);
      return;
    }
    setCode("");
    setRefocus((n) => n + 1);
  }

  if (!enrolment) {
    return (
      <div className="space-y-3">
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
        <Button
          variant="cta"
          size="lg"
          block
          disabled={!hydrated || pending === "start"}
          aria-busy={pending === "start"}
          onClick={() => void start()}
        >
          {pending === "start" ? t.starting : t.setupStart}
        </Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        void confirm(code);
      }}
    >
      <section className="space-y-3" aria-labelledby={`${savedId}-s1`}>
        <h2 id={`${savedId}-s1`} className="text-lg font-semibold text-ink">
          {t.step1}
        </h2>
        <p className="text-sm text-ink-muted">{t.step1Help}</p>
        <a href={enrolment.uri} className="inline-flex items-center gap-1.5 font-semibold text-navy-700 underline underline-offset-2">
          <ExternalLink aria-hidden="true" className="size-4" />
          {t.openApp}
        </a>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-ink">{t.keyLabel}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code data-testid="mfa-key" className="rounded-md bg-navy-50 px-3 py-2 font-mono text-base break-all text-navy-900">
              {enrolment.key}
            </code>
            <CopyButton text={enrolment.key.replaceAll(" ", "")} label={t.copy} copiedLabel={t.copied} />
          </div>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby={`${savedId}-s2`}>
        <h2 id={`${savedId}-s2`} className="text-lg font-semibold text-ink">
          {t.step2}
        </h2>
        <p className="text-sm text-ink-muted">{t.step2Help}</p>
        <ul data-testid="mfa-backup-codes" className="grid grid-cols-2 gap-2 rounded-md border border-border bg-surface p-3">
          {enrolment.backupCodes.map((c) => (
            <li key={c} className="font-mono text-base text-ink">
              {c}
            </li>
          ))}
        </ul>
        <CopyButton text={enrolment.backupCodes.join("\n")} label={t.copyCodes} copiedLabel={t.copied} />
        <label className="flex items-start gap-3 text-ink">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            className="mt-1 size-5 shrink-0 accent-navy-700"
          />
          <span>{t.savedCheck}</span>
        </label>
      </section>

      <section className="space-y-3" aria-labelledby={`${savedId}-s3`}>
        <h2 id={`${savedId}-s3`} className="text-lg font-semibold text-ink">
          {t.step3}
        </h2>
        <OtpInput
          ref={inputRef}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error) setError(null);
          }}
          label={t.codeLabel}
          invalid={Boolean(error)}
          disabled={!saved || pending !== null}
          describedBy={error ? errorId : undefined}
        />
        {error ? (
          <FormMessage id={errorId} tone="error">
            {error}
          </FormMessage>
        ) : null}
        <Button
          type="submit"
          variant="cta"
          size="lg"
          block
          disabled={!saved || code.length !== 6 || pending !== null}
          aria-busy={pending !== null}
        >
          {pending ? t.confirming : t.confirm}
        </Button>
      </section>
    </form>
  );
}
