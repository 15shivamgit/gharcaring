"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { sellPlanAction } from "@/lib/actions/admin-plans";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";

/*
 * Sell a plan by phone (P9-T08, 06 §18.2), on the customer's admin page: plan, home, UPI or cash,
 * an optional UPI reference. The plan is active at once; the server checks everything again.
 */

const inputClass = "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

type Option = { id: string; name: string };

export function SellPlanForm({
  customerId,
  plans,
  addresses,
  action,
  done,
  t,
  te,
}: {
  customerId: string;
  plans: Option[];
  addresses: Option[];
  action: typeof sellPlanAction;
  /** Where to go after the sale (the Plans tab with "Plan sold"). */
  done: string;
  t: Messages["admin"]["cu"]["pl"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [planId, setPlanId] = useState("");
  const [addressId, setAddressId] = useState(addresses.length === 1 ? addresses[0]!.id : "");
  const [method, setMethod] = useState<"upi" | "cash">("upi");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (!planId || !addressId) {
      setProblem(t.checkFields);
      return;
    }
    sending.current = true;
    setProblem(null);
    startTransition(async () => {
      try {
        const result = await action(customerId, { planId, addressId, method, reference: method === "upi" ? reference : "" });
        if (!result.ok) {
          setProblem(result.code !== "VALIDATION" && result.code in te ? te[result.code as keyof typeof te] : t.checkFields);
          return;
        }
        router.replace(done);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      } finally {
        sending.current = false;
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4" aria-label={t.sellTitle} data-testid="sell-plan-form">
      <p className="text-sm text-ink-muted">{t.sellIntro}</p>
      <fieldset disabled={!hydrated || pending} className="space-y-4">
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.plan}</span>
          <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={inputClass}>
            <option value="">{t.pickPlan}</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.home}</span>
          <select value={addressId} onChange={(e) => setAddressId(e.target.value)} className={inputClass}>
            <option value="">{t.pickHome}</option>
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t.method}</legend>
          <div className="flex gap-4">
            {(["upi", "cash"] as const).map((m) => (
              <label key={m} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} className="size-5 accent-navy-700" />
                {t[m]}
              </label>
            ))}
          </div>
        </fieldset>
        {method === "upi" ? (
          <label className="block space-y-1 text-sm font-medium">
            <span>{t.reference}</span>
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={40} className={inputClass} />
          </label>
        ) : null}
      </fieldset>
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      <Button type="submit" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.selling : t.sell}
      </Button>
    </form>
  );
}
