"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { startAssistedOnboardingAction } from "@/lib/actions/admin-onboarding";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

const input =
  "h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-ink focus:border-navy-700 aria-invalid:border-red-600";

/** 10 digits after dropping spaces, dashes and a +91 / 0 prefix (the server checks it properly). */
const tenDigits = (s: string) => s.replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");

/**
 * Assisted onboarding, first screen (P3-T14, FR-D-14): the technician's number and name, and the
 * privacy notice read out to them. Starting opens the registration steps for them (or their
 * partner page when the number already has a submitted application). From a lead's "Start partner
 * onboarding" (AC-T23) the number and name are filled in and starting marks the lead converted.
 */
export function OnboardPartnerForm({
  locale,
  t,
  te,
  initial,
}: {
  locale: string;
  t: Messages["admin"]["ob"];
  te: Messages["errors"];
  initial?: { phone: string; fullName: string; leadId: string };
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const badPhone = !/^[6-9]\d{9}$/.test(tenDigits(phone));
  const badName = fullName.trim().length < 2;
  const missing = badPhone || badName || !consent;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setProblem(null);
    if (missing) return;
    start(async () => {
      try {
        const result = await startAssistedOnboardingAction({ locale, phone, fullName, verbalConsent: consent, leadId: initial?.leadId });
        if (result.ok) return router.push(result.href);
        if (result.code === "VALIDATION") return setProblem(t.invalidPhone);
        setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <fieldset disabled={!hydrated || pending} className="space-y-5 sm:grid sm:grid-cols-2 sm:gap-5 sm:space-y-0">
        {initial ? (
          <p className="rounded-md bg-blue-50 p-3 text-sm text-ink sm:col-span-2" data-testid="from-lead">
            {t.fromLead}
          </p>
        ) : null}
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.phone}</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="off"
            maxLength={16}
            placeholder={t.phoneHint}
            className={cn(input, "tabular-nums")}
            aria-invalid={(tried && badPhone) || undefined}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.name}</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="off" className={input} aria-invalid={(tried && badName) || undefined} />
          <span className="block text-xs font-normal text-ink-muted">{t.nameHint}</span>
        </label>
        <div className={cn("space-y-2 rounded-md border bg-surface p-3 sm:col-span-2", tried && !consent ? "border-red-600" : "border-border")}>
          <p className="text-xs font-semibold text-ink-muted uppercase">{t.consentTitle}</p>
          <p className="text-sm italic">{t.consentScript}</p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-5 accent-navy-700" />
            {t.consentLabel}
          </label>
        </div>
      </fieldset>
      {tried && missing ? <FormMessage tone="error">{badPhone && phone ? t.invalidPhone : t.missing}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      <Button type="submit" variant="cta" block className="h-12 text-base sm:w-auto sm:min-w-64" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.starting : t.start}
      </Button>
    </form>
  );
}
