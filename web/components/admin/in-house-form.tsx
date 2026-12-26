"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { createInHouseTechnicianAction } from "@/lib/actions/admin-onboarding";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { ServiceIcon } from "@/components/shared/service-icon";
import { cn } from "@/lib/utils/cn";

const input =
  "h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-ink focus:border-navy-700 aria-invalid:border-red-600";

/** 10 digits after dropping spaces, dashes and a +91 / 0 prefix (the server checks it properly). */
const tenDigits = (s: string) => s.replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");

/**
 * Add an in-house technician (P3-T15, ADR-028): number, name, store, skills and the privacy
 * notice read out. One step — they are approved at once — then their partner page.
 */
export function InHouseForm({
  locale,
  stores,
  services,
  initialStoreId,
  t,
  ob,
  te,
}: {
  locale: string;
  stores: { id: string; name: string; city: string }[];
  services: { id: string; icon: string; name: string }[];
  initialStoreId: string | null;
  t: Messages["admin"]["ih"];
  ob: Messages["admin"]["ob"];
  te: Messages["errors"];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [storeId, setStoreId] = useState(initialStoreId ?? (stores.length === 1 ? stores[0]!.id : ""));
  const [skills, setSkills] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const badPhone = !/^[6-9]\d{9}$/.test(tenDigits(phone));
  const badName = fullName.trim().length < 2;
  const missing = badPhone || badName || !storeId || skills.length === 0 || !consent;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setProblem(null);
    if (missing) return;
    start(async () => {
      try {
        const result = await createInHouseTechnicianAction({ locale, phone, fullName, verbalConsent: consent, storeId, categoryIds: skills });
        if (result.ok) return router.push(result.href);
        if (result.code === "VALIDATION") return setProblem(te.VALIDATION);
        setProblem(result.code in te ? te[result.code as keyof typeof te] : te.generic);
      } catch {
        setProblem(navigator.onLine ? te.generic : te.network);
      }
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <fieldset disabled={!hydrated || pending} className="space-y-5 sm:grid sm:grid-cols-2 sm:gap-5 sm:space-y-0 lg:grid-cols-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.phone}</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="off"
            maxLength={16}
            placeholder={ob.phoneHint}
            className={cn(input, "tabular-nums")}
            aria-invalid={(tried && badPhone) || undefined}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.name}</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="off" className={input} aria-invalid={(tried && badName) || undefined} />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.store}</span>
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={input} aria-invalid={(tried && !storeId) || undefined}>
            <option value="">{t.storePick}</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.city}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="space-y-2 sm:col-span-2 lg:col-span-3">
          <legend className="text-sm font-medium">{t.skills}</legend>
          <p className="text-xs text-ink-muted">{t.skillsHint}</p>
          <div className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4", tried && skills.length === 0 && "rounded-[10px] outline-2 outline-offset-4 outline-red-600")}>
            {services.map((s) => {
              const on = skills.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSkills((list) => (on ? list.filter((x) => x !== s.id) : [...list, s.id]))}
                  className={cn(
                    "relative flex min-h-14 items-center gap-2 rounded-[10px] border-2 px-3 py-2 text-left text-sm font-semibold",
                    on ? "border-navy-700 bg-navy-50" : "border-border bg-surface hover:border-navy-700",
                  )}
                >
                  <ServiceIcon icon={s.icon} className="size-8 shrink-0" />
                  <span className="min-w-0 flex-1">{s.name}</span>
                  {on ? <Check aria-hidden="true" className="size-4 shrink-0 text-navy-700" /> : null}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className={cn("space-y-2 rounded-md border bg-surface p-3 sm:col-span-2 lg:col-span-3", tried && !consent ? "border-red-600" : "border-border")}>
          <p className="text-xs font-semibold text-ink-muted uppercase">{ob.consentTitle}</p>
          <p className="text-sm italic">{t.consentScript}</p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-5 accent-navy-700" />
            {ob.consentLabel}
          </label>
        </div>
      </fieldset>
      {tried && missing ? <FormMessage tone="error">{badPhone && phone ? ob.invalidPhone : t.missing}</FormMessage> : null}
      {problem ? <FormMessage tone="error">{problem}</FormMessage> : null}
      <Button type="submit" variant="cta" block className="h-12 text-base sm:w-auto sm:min-w-64" disabled={!hydrated || pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        {pending ? t.adding : t.add}
      </Button>
    </form>
  );
}
