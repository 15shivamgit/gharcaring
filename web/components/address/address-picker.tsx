"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin, Plus } from "lucide-react";
import { addressSummary, displayLabel } from "@/lib/address/display";
import type { Address } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils/cn";

export type PickerAddress = Pick<Address, "id" | "label" | "line1" | "area" | "city" | "pincode" | "isDefault">;

/**
 * Address chooser for forms (P1-T08; used by the booking flow in Phase 2). Shows the chosen
 * address with a "Change" button that opens a sheet of saved addresses, and submits the choice
 * as a hidden input (`name`, default `addressId`). Starts on the default address.
 */
export function AddressPicker({
  addresses,
  addNewHref,
  locale,
  t,
  name = "addressId",
  defaultValue,
  onChange,
}: {
  addresses: PickerAddress[];
  /** Address form URL, usually with `?next=` back to the current step. */
  addNewHref: string;
  locale: Locale;
  t: Messages["addresses"];
  name?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
}) {
  const initial =
    addresses.find((a) => a.id === defaultValue) ?? addresses.find((a) => a.isDefault) ?? addresses[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const [open, setOpen] = useState(false);
  const selected = addresses.find((a) => a.id === selectedId);

  const addNew = (
    <Link href={addNewHref} prefetch={false} className={buttonVariants({ variant: "outline", block: true })}>
      <Plus aria-hidden="true" />
      {t.picker.addNew}
    </Link>
  );

  if (!selected) return addNew;

  function choose(id: string) {
    setSelectedId(id);
    onChange?.(id);
    setOpen(false);
  }

  return (
    <div className="rounded-[var(--radius-lg)] border border-border bg-surface p-4">
      <input type="hidden" name={name} value={selectedId} />
      <div className="flex items-start gap-3">
        <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
        <div className="min-w-0 flex-1">
          <p className="font-bold text-ink">{displayLabel(selected.label, t)}</p>
          <p className="text-sm text-ink-muted" data-testid="picker-selected">
            {addressSummary(selected, locale)}
          </p>
        </div>
        <Button variant="light" size="sm" onClick={() => setOpen(true)}>
          {t.picker.change}
        </Button>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title={t.picker.title} closeLabel={t.picker.close}>
        <fieldset className="space-y-2">
          <legend className="sr-only">{t.picker.title}</legend>
          {addresses.map((a) => (
            <label
              key={a.id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-[10px] border-2 p-3",
                a.id === selectedId ? "border-navy-700 bg-navy-50" : "border-border bg-surface",
              )}
            >
              <input
                type="radio"
                name={`${name}-choice`}
                value={a.id}
                checked={a.id === selectedId}
                onChange={() => choose(a.id)}
                className="mt-1 size-5 shrink-0 accent-navy-700"
              />
              <span className="min-w-0">
                <span className="block font-semibold text-ink">
                  {displayLabel(a.label, t)}
                  {a.isDefault ? <span className="ml-2 text-xs font-semibold text-green-700">{t.default}</span> : null}
                </span>
                <span className="block text-sm text-ink-muted">{addressSummary(a, locale)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {addNew}
      </Sheet>
    </div>
  );
}
