"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bell, Check, Loader2, MapPin, MapPinX, Plus } from "lucide-react";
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
import { notifyAreaAction } from "@/lib/actions/areas";

/**
 * P4-T04: whether the address has a pin, or was saved without one on purpose (no map).
 * P4-T05: `served` — inside an active area (by its pin; without one, by its city).
 */
export type StepAddress = PickerAddress & { pinned: boolean; unconfirmed: boolean; served: boolean };

type Props = {
  service: string;
  addresses: StepAddress[];
  addNewHref: string;
  /** The edit screen of an address, `{id}` replaced, with `?next=` back to this step. */
  editHref: string;
  /** "Set the exact location of this address on the map first." (errors.LOCATION_REQUIRED) */
  needPin: string;
  /** "We don't serve this area yet…" (errors.AREA_NOT_SERVICEABLE) */
  outsideArea: string;
  stepOneHref: string;
  nextHref: string;
  locale: Locale;
  t: Messages["book"];
  ta: Messages["addresses"];
};

/**
 * Wizard step 2: saved addresses as radio cards + "Add new address" (P2-T06). P4-T04: an address
 * saved before maps (no pin) must get one first — "Set exact location on map" opens its edit
 * screen and comes back; one saved without a pin because there was no map can be booked.
 */
export function AddressStep(props: Props) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton className="h-40 w-full" />;
  return <AddressForm {...props} />;
}

function AddressForm({ service, addresses, addNewHref, editHref, needPin, outsideArea, stepOneHref, nextHref, locale, t, ta }: Props) {
  const router = useRouter();
  const [draft] = useState(() => loadDraft(service));
  const stepOneDone = draft.issues.length > 0 || draft.note.trim().length >= 3;
  const initial =
    addresses.find((a) => a.id === draft.addressId)?.id ?? addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "";
  const [selected, setSelected] = useState(initial);
  const [error, setError] = useState<"address" | "pin" | "outside" | null>(null);
  const chosen = addresses.find((a) => a.id === selected);
  const pinFirst = (a: StepAddress) => !a.pinned && !a.unconfirmed;
  // An old pinless address gets its pin first; where it is decides the area after that.
  const outside = (a: StepAddress) => !pinFirst(a) && !a.served;
  const needsPin = Boolean(chosen && pinFirst(chosen));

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
    setError(null);
    updateDraft(service, { addressId: id });
  }

  function next(event: React.FormEvent) {
    event.preventDefault();
    if (!chosen) return setError("address");
    if (needsPin) return setError("pin");
    if (outside(chosen)) return setError("outside");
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
      <div className="space-y-3 rounded-(--radius-lg) border border-dashed border-border bg-surface p-5 text-center">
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
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {addresses.map((a) => (
            <label
              key={a.id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-(--radius-lg) border-2 p-4",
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
                {outside(a) ? (
                  <span className="mt-1 flex items-center gap-1 text-sm font-medium text-red-600" data-testid="outside-area">
                    <MapPinX aria-hidden="true" className="size-4 shrink-0" />
                    {t.outsideArea}
                  </span>
                ) : null}
                {!a.pinned ? (
                  <span className={cn("mt-1 flex items-center gap-1 text-sm font-medium", a.unconfirmed ? "text-ink-muted" : "text-orange-700")} data-testid="pin-missing">
                    <MapPin aria-hidden="true" className="size-4 shrink-0" />
                    {a.unconfirmed ? t.pinUnconfirmed : t.pinMissing}
                  </span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {chosen && outside(chosen) ? <NotifyArea key={chosen.id} addressId={chosen.id} t={t} /> : null}
      {chosen && !chosen.pinned ? (
        <Link
          href={editHref.replace("{id}", chosen.id)}
          prefetch={false}
          className={buttonVariants({ variant: needsPin ? "primary" : "outline", block: true })}
          data-testid="set-pin"
        >
          <MapPin aria-hidden="true" />
          {t.setPin}
        </Link>
      ) : null}
      {addNew}
      <div className="sticky bottom-20 z-10 space-y-2 bg-bg/95 pt-2 pb-1 md:bottom-4">
        {error ? <FormMessage tone="error">{error === "pin" ? needPin : error === "outside" ? outsideArea : t.needAddress}</FormMessage> : null}
        <Button type="submit" variant="cta" block size="lg">
          {t.continue}
          <ArrowRight aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

/** "Notify me when you launch here" for an address outside our areas (P4-T05). */
function NotifyArea({ addressId, t }: { addressId: string; t: Messages["book"] }) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "failed">("idle");
  const [, startTransition] = useTransition();

  function notify() {
    setState("sending");
    startTransition(async () => {
      try {
        const result = await notifyAreaAction(addressId);
        setState(result.ok ? "done" : "failed");
      } catch {
        setState("failed");
      }
    });
  }

  if (state === "done") {
    return (
      <p role="status" className="flex items-center gap-2 rounded-(--radius-lg) border border-green-700 bg-green-50 p-3 text-sm font-semibold text-green-700" data-testid="area-notified">
        <Check aria-hidden="true" className="size-4 shrink-0" />
        {t.notifyDone}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <Button type="button" variant="primary" block onClick={notify} disabled={state === "sending"} aria-busy={state === "sending"} data-testid="notify-area">
        {state === "sending" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Bell aria-hidden="true" />}
        {t.notifyMe}
      </Button>
      {state === "failed" ? <FormMessage tone="error">{t.notifyFailed}</FormMessage> : null}
    </div>
  );
}
