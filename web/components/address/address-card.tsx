import Link from "next/link";
import { MapPin, MapPinOff, Pencil } from "lucide-react";
import type { Address } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { setDefaultAddressAction } from "@/lib/actions/addresses";
import { addressSummary, displayCity, displayLabel } from "@/lib/address/display";
import { buttonVariants } from "@/components/ui/button";
import { DeleteAddressButton } from "./delete-address-button";

/** One saved address with its actions (P1-T08). */
export function AddressCard({ address, locale, t }: { address: Address; locale: Locale; t: Messages["addresses"] }) {
  const label = displayLabel(address.label, t);
  return (
    <article
      aria-label={label}
      className="flex h-full flex-col gap-3 rounded-(--radius-lg) border border-border bg-surface p-4"
      data-testid="address-card"
    >
      <div className="flex items-start gap-3">
        <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink">{label}</span>
            {address.isDefault ? (
              <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">{t.default}</span>
            ) : null}
          </p>
          <p className="text-ink">{address.line1}</p>
          <p className="text-sm text-ink-muted">
            {[address.area, address.landmark].filter(Boolean).join(" · ")}
          </p>
          <p className="text-sm text-ink-muted">
            {displayCity(address.city, locale)} {address.pincode}
          </p>
          {address.lat === null || address.lng === null ? (
            <p
              className="flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 text-sm font-semibold text-amber-800"
              data-testid="pin-missing"
            >
              <MapPinOff aria-hidden="true" className="size-4 shrink-0" />
              {t.pinMissing}
            </p>
          ) : null}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-border pt-2">
        {!address.isDefault ? (
          <form action={setDefaultAddressAction}>
            <input type="hidden" name="id" value={address.id} />
            <button type="submit" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              {t.makeDefault}
            </button>
          </form>
        ) : null}
        <Link
          href={`/${locale}/app/addresses/${address.id}/edit`}
          prefetch={false}
          className={buttonVariants({ variant: "ghost", size: "sm" })}
        >
          <Pencil aria-hidden="true" />
          {t.edit}
        </Link>
        <DeleteAddressButton id={address.id} summary={addressSummary(address, locale)} t={t} />
      </div>
    </article>
  );
}
