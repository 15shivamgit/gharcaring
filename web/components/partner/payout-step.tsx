"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Landmark, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { IFSC, UPI_ID } from "@/lib/validation/mechanic-limits";
import { savePayoutAction } from "@/lib/actions/partner-onboarding";
import type { WizardTarget } from "@/lib/mechanics/wizard";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Method = "upi" | "bank";
type FieldError = keyof Messages["partner"]["onb"]["payoutErrors"];

const input =
  "h-14 w-full rounded-md border-2 border-border bg-surface px-4 text-lg text-ink focus:border-navy-700 aria-invalid:border-red-600";

/**
 * Registration step 4 (P3-T03, FR-M-03): a UPI ID or a bank account, checked for format in the
 * browser and again by the service. Optional — "Skip for now" goes straight to review. Only the
 * last 4 digits of an account number are kept, so a saved account is shown, not refilled.
 */
export function PayoutStep({
  target,
  initial,
  t,
  te,
}: {
  target: WizardTarget;
  initial: { upiId: string | null; bank: { name: string | null; last4: string; ifsc: string | null } | null };
  t: Messages["partner"]["onb"];
  te: Messages["errors"];
}) {
  const id = useId();
  const router = useRouter();
  const hydrated = useHydrated();
  const [method, setMethod] = useState<Method>(initial.bank ? "bank" : "upi");
  const [upi, setUpi] = useState(initial.upiId ?? "");
  const [editBank, setEditBank] = useState(!initial.bank);
  const [name, setName] = useState(initial.bank?.name ?? "");
  const [number, setNumber] = useState("");
  const [again, setAgain] = useState("");
  const [ifsc, setIfsc] = useState(initial.bank?.ifsc ?? "");
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const digits = number.replace(/[\s-]/g, "");
  const errors = new Set<FieldError>();
  if (method === "upi" && !UPI_ID.test(upi.trim())) errors.add("upi");
  if (method === "bank" && editBank) {
    if (name.trim().length < 2) errors.add("name");
    if (!/^\d{9,18}$/.test(digits)) errors.add("number");
    else if (again.replace(/[\s-]/g, "") !== digits) errors.add("mismatch");
    if (!IFSC.test(ifsc.trim())) errors.add("ifsc");
  }
  const shown = (e: FieldError) => tried && errors.has(e);

  function save() {
    setTried(true);
    setProblem(null);
    if (errors.size) return;
    const mechanicId = target.mechanicId;
    const payload =
      method === "upi"
        ? ({ mechanicId, method: "upi", upiId: upi.trim() } as const)
        : editBank
          ? ({ mechanicId, method: "bank", bankAccountName: name, bankAccountNumber: digits, bankIfsc: ifsc.trim() } as const)
          : ({ mechanicId, method: "keep" } as const);
    startSave(async () => {
      try {
        const result = await savePayoutAction(payload);
        if (!result.ok) return setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
        router.push(`${target.base}/review`);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    // Disabled until hydrated: a tap or a picked photo before React is ready would be lost.
    // Wide screens: the method on the left, its details on the right, Continue under the details (column width).
    <fieldset disabled={!hydrated} className="min-w-0">
      {/* A grid inside the fieldset (not on it): older browsers ignore grid on <fieldset>. */}
      <div className="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <fieldset className="space-y-3">
          <legend className="text-lg font-semibold">{t.payoutTitle}</legend>
          <p className="text-sm text-ink-muted">{t.payoutHelp}</p>
          <div className="grid grid-cols-2 gap-3">
            {(["upi", "bank"] as const).map((m) => {
              const on = method === m;
              const Icon = m === "upi" ? Smartphone : Landmark;
              return (
                <label
                  key={m}
                  className={cn(
                    "flex min-h-16 cursor-pointer items-center gap-2 rounded-(--radius-lg) border-2 p-3 text-base font-semibold",
                    on ? "border-navy-700 bg-navy-50 text-navy-700" : "border-border bg-surface hover:border-navy-700",
                  )}
                >
                  <input type="radio" name={`${id}-method`} value={m} checked={on} onChange={() => setMethod(m)} className="size-5 shrink-0 accent-navy-700" />
                  <Icon aria-hidden="true" className="size-6" />
                  {t.payoutMethods[m]}
                </label>
              );
            })}
          </div>
        </fieldset>

        {method === "upi" ? (
          <Field id={`${id}-upi`} label={t.upiId} help={t.upiHelp} error={shown("upi") ? t.payoutErrors.upi : null}>
            {(a11y) => (
              <input
                {...a11y}
                value={upi}
                onChange={(e) => setUpi(e.target.value)}
                inputMode="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                placeholder="name@bank"
                maxLength={320}
                className={input}
              />
            )}
          </Field>
        ) : editBank ? (
          // sm+: name across, the two account-number fields side by side, IFSC beside the security note.
          <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
            <Field id={`${id}-name`} label={t.bankName} error={shown("name") ? t.payoutErrors.name : null} className="sm:col-span-2">
              {(a11y) => <input {...a11y} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" className={input} />}
            </Field>
            <Field id={`${id}-number`} label={t.bankNumber} error={shown("number") ? t.payoutErrors.number : null}>
              {(a11y) => (
                <input {...a11y} value={number} onChange={(e) => setNumber(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={24} className={cn(input, "tracking-wider tabular-nums")} />
              )}
            </Field>
            <Field id={`${id}-again`} label={t.bankNumberConfirm} error={shown("mismatch") ? t.payoutErrors.mismatch : null}>
              {(a11y) => (
                <input {...a11y} value={again} onChange={(e) => setAgain(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={24} className={cn(input, "tracking-wider tabular-nums")} />
              )}
            </Field>
            <Field id={`${id}-ifsc`} label={t.bankIfsc} help={t.ifscHelp} error={shown("ifsc") ? t.payoutErrors.ifsc : null}>
              {(a11y) => (
                <input
                  {...a11y}
                  value={ifsc}
                  onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="SBIN0001234"
                  maxLength={11}
                  className={cn(input, "uppercase tracking-wider")}
                />
              )}
            </Field>
            <p className="flex gap-2 rounded-md bg-navy-50 p-3 text-sm text-ink">
              <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
              {t.bankSecurity}
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-(--radius-lg) border-2 border-border bg-surface p-4" data-testid="bank-saved">
            <div className="min-w-0">
              <p className="font-semibold">{initial.bank!.name}</p>
              <p className="text-ink-muted tabular-nums">{fmt(t.bankSaved, { last4: initial.bank!.last4, ifsc: initial.bank!.ifsc ?? "" })}</p>
            </div>
            <Button variant="outline" onClick={() => setEditBank(true)}>
              {t.change}
            </Button>
          </div>
        )}

        <div aria-hidden="true" className="h-12 md:hidden" /> {/* room for the extra "Skip" link in the fixed footer */}
        <div data-own-bottom-bar className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface p-4 md:static md:border-0 md:bg-transparent md:p-0 lg:col-start-2">
          <div className="mx-auto max-w-xl space-y-2 md:mx-0 md:max-w-md lg:max-w-none">
            {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
            <Button variant="cta" block className="h-14 text-lg" onClick={save} disabled={saving} aria-busy={saving}>
              {saving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {saving ? t.saving : t.continue}
            </Button>
            <Link
              href={`${target.base}/review`}
              className="flex min-h-11 items-center justify-center text-base font-semibold text-navy-700 underline-offset-4 hover:underline"
            >
              {t.skipPayout}
            </Link>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

/** Label above, help and error below; the label is only the field name (help is a description). */
function Field({
  id,
  label,
  help,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  error: string | null;
  className?: string;
  children: (a11y: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const described = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return (
    <div className={cn("space-y-2", className)}>
      <label htmlFor={id} className="block text-lg font-semibold">
        {label}
      </label>
      {children({ id, ...(error ? { "aria-invalid": true as const } : {}), ...(described ? { "aria-describedby": described } : {}) })}
      {help ? (
        <p id={`${id}-help`} className="text-sm text-ink-muted">
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
