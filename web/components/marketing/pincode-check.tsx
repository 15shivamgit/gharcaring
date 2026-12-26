"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Bell, CheckCircle2, Loader2, MapPinned, Search } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { CITIES, cityKeyOf } from "@/lib/catalog/cities";
import { PIN_RE } from "@/lib/areas/pincode-import";
import { LeadForm } from "@/components/leads/lead-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * "Do we serve my area?" (P4-T05, FR-A-12, 08 widget): a PIN → GET /api/serviceability. Served →
 * a link to book; not yet → "Notify me" opens the lead form with the PIN. Works before login; only
 * a hint — the booking is decided by the map pin.
 */

type Result = { pincode: string; city: string | null } | null;
type Problem = "invalid" | "busy" | "failed";

const input =
  "h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base tabular-nums text-ink focus:border-navy-700 aria-invalid:border-red-600";

export function PincodeCheck({ bookHref, locale, t, tl }: { bookHref: string; locale: Locale; t: Messages["pincode"]; tl: Messages["leads"] }) {
  const id = useId();
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notify, setNotify] = useState(false);
  const asked = useRef(0);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    const pincode = value.replace(/\s+/g, "");
    setResult(null);
    setNotify(false);
    if (!PIN_RE.test(pincode)) return setProblem("invalid");
    setProblem(null);
    setChecking(true);
    const ask = ++asked.current;
    try {
      const res = await fetch(`/api/serviceability?pincode=${pincode}`);
      if (ask !== asked.current) return; // a newer check is on its way
      if (res.status === 429) return setProblem("busy");
      if (!res.ok) return setProblem(res.status === 400 ? "invalid" : "failed");
      const body = (await res.json()) as { city: string | null };
      setResult({ pincode, city: body.city });
    } catch {
      if (ask === asked.current) setProblem("failed");
    } finally {
      if (ask === asked.current) setChecking(false);
    }
  }

  const key = result?.city ? cityKeyOf(result.city) : null;
  const cityName = key ? CITIES.find((c) => c.key === key)![locale] : result?.city;

  return (
    <div className="space-y-3" data-testid="pincode-check">
      <form onSubmit={check} noValidate className="space-y-1">
        <label htmlFor={`${id}-pin`} className="block text-sm font-semibold text-ink">
          {t.label}
        </label>
        <div className="flex gap-2">
          <input
            id={`${id}-pin`}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={7}
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d\s]/g, ""))}
            placeholder={t.placeholder}
            aria-invalid={problem === "invalid" || undefined}
            className={cn(input, "min-w-0 flex-1")}
          />
          <Button type="submit" variant="primary" disabled={checking} aria-busy={checking} className="shrink-0">
            {checking ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Search aria-hidden="true" />}
            {checking ? t.checking : t.check}
          </Button>
        </div>
      </form>

      {problem ? <FormMessage tone="error">{t[problem]}</FormMessage> : null}

      {result && cityName ? (
        <div role="status" className="space-y-2 rounded-(--radius-lg) border border-green-700 bg-green-50 p-4" data-testid="pincode-served">
          <p className="flex items-center gap-2 font-semibold text-green-700">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
            {fmt(t.served, { city: cityName, pincode: result.pincode })}
          </p>
          <p className="text-sm text-ink-muted">{t.servedNote}</p>
          <Link href={bookHref} className={buttonVariants({ variant: "cta", size: "sm" })}>
            {t.book}
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      {result && !cityName ? (
        <div role="status" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="pincode-not-served">
          <p className="flex items-center gap-2 font-semibold text-ink">
            <MapPinned aria-hidden="true" className="size-5 shrink-0 text-orange-700" />
            {fmt(t.notServed, { pincode: result.pincode })}
          </p>
          <p className="text-sm text-ink-muted">{t.notServedBody}</p>
          {notify ? (
            <LeadForm form="area" source="area_check" pincode={result.pincode} locale={locale} t={tl} />
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => setNotify(true)}>
              <Bell aria-hidden="true" />
              {t.notify}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}
