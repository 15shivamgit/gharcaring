"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { useOffline } from "next/offline";
import { Loader2, Phone } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { verifyStartOtpAction } from "@/lib/actions/partner-jobs";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/auth/form-message";

const EMPTY = ["", "", "", ""];

/**
 * Start-code entry (P3-T08, 06 §5): four boxes (typing or pasting moves along), tries left, and
 * "Call support" once the code is locked. The server counts the tries; `triesLeft` comes back
 * fresh after every wrong code because the action refreshes the page.
 */
export function StartCodeSheet({
  open,
  onClose,
  bookingId,
  triesLeft,
  support,
  t,
  te,
}: {
  open: boolean;
  onClose: () => void;
  bookingId: string;
  triesLeft: number;
  support: { href: string; label: string } | null;
  t: Messages["partner"]["job"];
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const noNetwork = useOffline(); // P6-T08: no network, nothing to send; the global banner says why
  const [digits, setDigits] = useState<string[]>(EMPTY);
  const [problem, setProblem] = useState<keyof Messages["errors"] | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const locked = triesLeft <= 0 || problem === "OTP_LOCKED";
  const code = digits.join("");

  // The dialog focuses its close button first; the first box is what the mechanic needs.
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => boxes.current[0]?.focus(), 0);
    return () => clearTimeout(id);
  }, [open]);

  function fill(from: number, raw: string) {
    const typed = raw.replace(/\D/g, "");
    const next = [...digits];
    if (!typed) {
      next[from] = "";
      setDigits(next);
      return;
    }
    let at = from;
    for (const ch of typed) {
      if (at > 3) break;
      next[at++] = ch;
    }
    setDigits(next);
    boxes.current[Math.min(at, 3)]?.focus();
  }

  function onKeyDown(i: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[i] && i > 0) {
      event.preventDefault();
      const next = [...digits];
      next[i - 1] = "";
      setDigits(next);
      boxes.current[i - 1]?.focus();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 4 || sending.current) return;
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await verifyStartOtpAction(bookingId, code);
        if (result.ok) {
          setDigits(EMPTY);
          onClose();
          return;
        }
        setProblem(result.code in te ? (result.code as keyof Messages["errors"]) : "generic");
        setDigits(EMPTY);
        boxes.current[0]?.focus();
      } catch {
        setProblem(navigator.onLine ? "generic" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <Sheet open={open} onClose={onClose} title={locked ? t.lockedTitle : t.codeTitle} closeLabel={t.close}>
      {locked ? (
        <div className="space-y-4" data-testid="start-code-locked">
          <p className="rounded-md bg-red-50 p-3 text-sm font-medium text-red-600">{t.lockedBody}</p>
          {support ? (
            <a href={support.href} className={buttonVariants({ variant: "primary", block: true })}>
              <Phone aria-hidden="true" />
              {t.callSupport} · {support.label}
            </a>
          ) : (
            <p className="text-sm text-ink-muted">{t.noSupport}</p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <p className="text-sm text-ink-muted">{t.codeBody}</p>
          <fieldset className="space-y-2">
            <legend className="sr-only">{t.codeLegend}</legend>
            <div className="flex justify-center gap-3">
              {digits.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => {
                    boxes.current[i] = el;
                  }}
                  value={d}
                  onChange={(e) => fill(i, e.target.value)}
                  onKeyDown={(e) => onKeyDown(i, e)}
                  onFocus={(e) => e.target.select()}
                  inputMode="numeric"
                  autoComplete={i === 0 ? "one-time-code" : "off"}
                  pattern="[0-9]*"
                  maxLength={4}
                  aria-label={fmt(t.digit, { n: i + 1 })}
                  aria-invalid={problem === "OTP_INVALID" || undefined}
                  className="size-14 rounded-md border-2 border-border bg-surface text-center text-2xl font-bold tabular-nums focus:border-navy-700 focus:outline-none"
                  data-testid="start-code-digit"
                />
              ))}
            </div>
          </fieldset>
          <p className="text-center text-sm font-medium text-ink-muted" data-testid="start-code-tries">
            {triesLeft === 1 ? t.oneTryLeft : fmt(t.triesLeft, { n: triesLeft })}
          </p>
          {problem ? <FormMessage tone="error">{te[problem]}</FormMessage> : null}
          <Button type="submit" variant="cta" size="lg" block disabled={!hydrated || pending || noNetwork || code.length !== 4}>
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {pending ? t.checking : t.codeSubmit}
          </Button>
        </form>
      )}
    </Sheet>
  );
}
