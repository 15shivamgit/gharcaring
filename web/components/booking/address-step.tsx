"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";
import { addressSummary, displayLabel } from "@/lib/address/display";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { loadDraft, updateDraft } from "@/lib/booking/draft";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import type { PickerAddress } from "@/components/address/address-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

type Props = {
  service: string;
  addresses: PickerAddress[];
  addNewHref: string;
  stepOneHref: string;
  nextHref: string;
  locale: Locale;
  t: Messages["book"];
  ta: Messages["addresses"];
};

/** Wizard step 2: saved addresses as radio cards + "Add new address" (P2-T06). */
export function AddressStep(props: Props) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton className="h-40 w-full" />;
  return <AddressForm {...props} />;
}

function AddressForm({ service, addresses, addNewHref, stepOneHref, nextHref, locale, t, ta }: Props) {
  const router = useRouter();
  const [draft] = useState(() => loadDraft(service));
  const stepOneDone = draft.issues.length > 0 || draft.note.trim().length >= 3;
  const initial =
    addresses.find((a) => a.id === draft.addressId)?.id ?? addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "";
  const [selected, setSelected] = useState(initial);
  const [error, setError] = useState(false);

  if (!stepOneDone) {
    return (
      <div className="space-y-3">
        <FormMessage tone="error">{t.missingStep}</FormMessage>
        <Link href={stepOneHref} className={buttonVariants({ variant: "primary" })}>
          {t.back}
        </Link>
      </div>
    );
  }

  function choose(id: string) {
    setSelected(id);
    setError(false);
    updateDraft(service, { addressId: id });
  }

  function next(event: React.FormEvent) {
    event.preventDefault();
    if (!addresses.some((a) => a.id === selected)) return setError(true);
    updateDraft(service, { addressId: selected });
    router.push(nextHref);
  }

  const addNew = (
    <Link href={addNewHref} prefetch={false} className={buttonVariants({ variant: "outline", block: true })}>
      <Plus aria-hidden="true" />
      {t.addAddress}
    </Link>
  );

  if (addresses.length === 0) {
    return (
      <div className="space-y-3 rounded-[var(--radius-lg)] border border-dashed border-border bg-surface p-5 text-center">
        <p className="font-semibold">{t.noAddressTitle}</p>
        <p className="text-sm text-ink-muted">{t.noAddressBody}</p>
        {addNew}
      </div>
    );
  }

  return (
    <form onSubmit={next} className="space-y-4" noValidate>
      <fieldset className="space-y-2">
        <legend className="text-lg font-semibold">{t.addressTitle}</legend>
        <p className="pb-1 text-sm text-ink-muted">{t.addressHint}</p>
        {addresses.map((a) => (
          <label
            key={a.id}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-[var(--radius-lg)] border-2 p-4",
              a.id === selected ? "border-navy-700 bg-navy-50" : "border-border bg-surface",
            )}
          >
            <input
              type="radio"
              name="addressId"
              value={a.id}
              checked={a.id === selected}
              onChange={() => choose(a.id)}
              className="mt-1 size-5 shrink-0 accent-navy-700"
            />
            <span className="min-w-0">
              <span className="block font-semibold text-ink">
                {displayLabel(a.label, ta)}
                {a.isDefault ? <span className="ml-2 text-xs font-semibold text-green-700">{ta.default}</span> : null}
              </span>
              <span className="block text-sm text-ink-muted">{addressSummary(a, locale)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {addNew}
      <div className="sticky bottom-20 z-10 space-y-2 bg-bg/95 pt-2 pb-1 md:bottom-4">
        {error ? <FormMessage tone="error">{t.needAddress}</FormMessage> : null}
        <Button type="submit" variant="cta" block size="lg">
          {t.continue}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}
