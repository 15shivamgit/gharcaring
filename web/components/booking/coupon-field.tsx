"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2, TicketPercent, X } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatINR } from "@/lib/utils/money";
import { checkCouponAction } from "@/lib/actions/bookings";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

export type AppliedCoupon = { code: string; discountPaise: number };

/**
 * "Have a coupon or referral code?" on the wizard's last step (P9-T01, 06 §17.1, 08 §1.3): Apply
 * checks the code on the server and shows what it takes off the visit fee; Confirm booking sends
 * it, and the booking transaction checks it again.
 */
export function CouponField({
  categoryId,
  applied,
  onChange,
  locale,
  t,
  te,
}: {
  categoryId: string;
  applied: AppliedCoupon | null;
  onChange: (coupon: AppliedCoupon | null) => void;
  locale: Locale;
  t: Messages["coupon"];
  te: Messages["errors"];
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function apply() {
    if (sending.current) return; // a second tap before React re-renders
    const code = value.trim();
    if (!code) return setProblem(t.enterCode);
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await checkCouponAction(code, categoryId);
        if (result.ok) onChange({ code: result.code, discountPaise: result.discountPaise });
        else setProblem(result.code in te ? te[result.code as keyof Messages["errors"]] : te.generic);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md bg-green-50 p-3 text-sm" data-testid="coupon-applied">
        <p className="flex items-center gap-2 font-medium text-green-700">
          <TicketPercent aria-hidden="true" className="size-5 shrink-0" />
          {fmt(t.applied, { code: applied.code, amount: formatINR(applied.discountPaise, locale) })}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            onChange(null);
            setValue("");
            setOpen(true);
          }}
        >
          <X aria-hidden="true" />
          {t.remove}
        </Button>
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-700 hover:underline">
        <TicketPercent aria-hidden="true" className="size-5" />
        {t.haveCode}
      </button>
    );
  }

  return (
    <div className="space-y-2" data-testid="coupon-field">
      <label htmlFor="coupon-code" className="text-sm font-semibold">
        {t.codeLabel}
      </label>
      <div className="flex gap-2">
        <input
          id="coupon-code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          value={value}
          aria-invalid={problem ? true : undefined}
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            setProblem(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          className="h-12 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-base tracking-wide uppercase focus:border-navy-700 aria-invalid:border-red-600"
        />
        <Button type="button" variant="primary" onClick={apply} disabled={pending} aria-busy={pending}>
          {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {pending ? t.applying : t.apply}
        </Button>
      </div>
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
    </div>
  );
}
