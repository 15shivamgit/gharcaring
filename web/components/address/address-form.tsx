"use client";

import { useActionState, useId, useRef, useState } from "react";
import { saveAddressAction, type AddressFormState } from "@/lib/actions/addresses";
import { cityChoice, labelChoice, type LabelChoice } from "@/lib/address/display";
import { CITIES } from "@/lib/catalog/cities";
import type { Address } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { AddressErrorKey, AddressValues } from "@/lib/validation/address";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";
import { track } from "@/lib/analytics/track";
import type { PlaceArea } from "@/lib/maps/provider";
import { LocationPicker, type PinState } from "@/components/map/location-picker";

type Strings = Messages["addresses"];
type Initial = Pick<Address, "id" | "label" | "line1" | "area" | "landmark" | "city" | "pincode" | "isDefault" | "lat" | "lng">;

const inputClass = (error: boolean) =>
  cn(
    "h-12 w-full rounded-[10px] border-2 bg-surface px-3 text-lg text-ink focus:border-navy-700",
    error ? "border-red-600" : "border-border",
  );

/**
 * Add / edit an address (P1-T08). Validated on the server with the shared zod schema
 * (lib/validation/address.ts); works without JavaScript except the "Other" fields, which are
 * always present but only shown when chosen. P4-T03: the location picker comes first and sends
 * `lat` / `lng` with the form (required from P4-T04 unless the map wasn't available); what's at
 * the pin fills only empty fields.
 */
export function AddressForm({
  initial,
  locale,
  next,
  t,
  tm,
}: {
  initial?: Initial;
  locale: Locale;
  next?: string | null;
  t: Strings;
  tm: Messages["map"];
}) {
  const [state, action, pending] = useActionState<AddressFormState, FormData>(saveAddressAction, {
    errors: {},
    formError: null,
  });
  const id = useId();
  const v = state.values;
  const [label, setLabel] = useState<LabelChoice>(labelChoice(initial?.label));
  const [city, setCity] = useState<string>(cityChoice(initial?.city));
  const hasFieldErrors = Object.keys(state.errors).length > 0;
  const form = useRef<HTMLFormElement>(null);
  const pinState = useRef<PinState | null>(null);
  const pinTracked = useRef(false);

  /** Reverse geocode only suggests (05 §4 mitigation 5): an empty area / PIN gets it, typed text stays. */
  const fillFromPin = (place: PlaceArea) => {
    const fill = (name: string, value: string) => {
      const input = form.current?.elements.namedItem(name);
      if (input instanceof HTMLInputElement && !input.value.trim() && value) input.value = value;
    };
    fill("area", place.area || place.locality);
    fill("pincode", place.pincode);
  };

  /** address_pin_set (05 §4): once per form, when it is sent with a pin the customer set here. */
  const onSubmit = () => {
    const p = pinState.current;
    if (!p || pinTracked.current) return;
    pinTracked.current = true;
    track("address_pin_set", { method: p.method, outcome: p.outcome, city });
  };

  const err = (field: keyof AddressValues): AddressErrorKey | undefined => state.errors[field];
  const describe = (field: keyof AddressValues, help?: string) =>
    [err(field) ? `${id}-${field}-error` : null, help].filter(Boolean).join(" ") || undefined;
  const errorText = (field: keyof AddressValues) => {
    const key = err(field);
    return key ? (
      <FormMessage id={`${id}-${field}-error`} tone="error">
        {t.errors[key]}
      </FormMessage>
    ) : null;
  };

  return (
    <form ref={form} action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}

      {hasFieldErrors ? <FormMessage tone="error">{t.errors.fixBelow}</FormMessage> : null}
      {state.formError ? <FormMessage tone="error">{t.errors[state.formError]}</FormMessage> : null}

      {/* From lg: the map on the left (stays in view), the fields on the right. */}
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        <div className="lg:sticky lg:top-24">
          <LocationPicker
            cityKey={city}
            initial={initial?.lat != null && initial.lng != null ? { lat: initial.lat, lng: initial.lng } : null}
            t={tm}
            onChange={(s) => (pinState.current = s)}
            onPlace={fillFromPin}
            invalid={state.formError === "location"}
          />
        </div>

        <div className="min-w-0 space-y-5">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold text-ink">{t.labelLegend}</legend>
            <div className="flex flex-wrap gap-2">
              {(["home", "office", "other"] as const).map((choice) => (
                <label
                  key={choice}
                  className={cn(
                    "flex h-11 cursor-pointer items-center rounded-full border-2 px-4 font-semibold has-focus-visible:outline-2 has-focus-visible:outline-navy-700",
                    label === choice ? "border-navy-700 bg-navy-50 text-navy-700" : "border-border bg-surface text-ink",
                  )}
                >
                  <input
                    type="radio"
                    name="labelChoice"
                    value={choice}
                    checked={label === choice}
                    onChange={() => setLabel(choice)}
                    className="sr-only"
                  />
                  {t[choice]}
                </label>
              ))}
            </div>
            <div className={cn("space-y-1.5 pt-1", label !== "other" && "hidden")}>
              <label htmlFor={`${id}-labelCustom`} className="block text-sm font-semibold text-ink">
                {t.customLabel}
              </label>
              <input
                id={`${id}-labelCustom`}
                name="labelCustom"
                type="text"
                maxLength={40}
                placeholder={t.customLabelPlaceholder}
                defaultValue={v?.labelCustom ?? (labelChoice(initial?.label) === "other" ? initial?.label : "")}
                aria-invalid={err("label") ? true : undefined}
                aria-describedby={describe("label")}
                className={inputClass(Boolean(err("label")))}
              />
              {errorText("label")}
            </div>
          </fieldset>

          <Field id={id} name="line1" label={t.line1} error={errorText("line1")}>
            <input
              id={`${id}-line1`}
              name="line1"
              type="text"
              autoComplete="address-line1"
              maxLength={255}
              defaultValue={v?.line1 ?? initial?.line1 ?? ""}
              aria-invalid={err("line1") ? true : undefined}
              aria-describedby={describe("line1")}
              className={inputClass(Boolean(err("line1")))}
            />
          </Field>

          <Field id={id} name="area" label={t.area} error={errorText("area")}>
            <input
              id={`${id}-area`}
              name="area"
              type="text"
              autoComplete="address-level3"
              maxLength={120}
              defaultValue={v?.area ?? initial?.area ?? ""}
              aria-invalid={err("area") ? true : undefined}
              aria-describedby={describe("area")}
              className={inputClass(Boolean(err("area")))}
            />
          </Field>

          <Field id={id} name="landmark" label={t.landmark} error={errorText("landmark")}>
            <input
              id={`${id}-landmark`}
              name="landmark"
              type="text"
              maxLength={120}
              placeholder={t.landmarkPlaceholder}
              defaultValue={v?.landmark ?? initial?.landmark ?? ""}
              aria-invalid={err("landmark") ? true : undefined}
              aria-describedby={describe("landmark")}
              className={inputClass(Boolean(err("landmark")))}
            />
          </Field>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-city`} className="block text-sm font-semibold text-ink">
                {t.city}
              </label>
              <select
                id={`${id}-city`}
                name="cityChoice"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputClass(Boolean(err("city")) && city !== "other")}
              >
                {CITIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c[locale]}
                  </option>
                ))}
                <option value="other">{t.cityOther}</option>
              </select>
              <div className={cn("space-y-1.5 pt-2", city !== "other" && "hidden")}>
                <label htmlFor={`${id}-cityCustom`} className="block text-sm font-semibold text-ink">
                  {t.cityCustom}
                </label>
                <input
                  id={`${id}-cityCustom`}
                  name="cityCustom"
                  type="text"
                  autoComplete="address-level2"
                  maxLength={64}
                  defaultValue={v?.cityCustom ?? (cityChoice(initial?.city) === "other" ? initial?.city : "")}
                  aria-invalid={err("city") ? true : undefined}
                  aria-describedby={describe("city")}
                  className={inputClass(Boolean(err("city")))}
                />
              </div>
              {errorText("city")}
            </div>

            <Field id={id} name="pincode" label={t.pincode} error={errorText("pincode")}>
              <input
                id={`${id}-pincode`}
                name="pincode"
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                maxLength={7}
                defaultValue={v?.pincode ?? initial?.pincode ?? ""}
                aria-invalid={err("pincode") ? true : undefined}
                aria-describedby={describe("pincode", `${id}-pincode-help`)}
                className={inputClass(Boolean(err("pincode")))}
              />
              <p id={`${id}-pincode-help`} className="text-sm text-ink-muted">
                {t.pincodeHelp}
              </p>
            </Field>
          </div>

          {!initial?.isDefault ? (
            <label className="flex cursor-pointer items-center gap-3 rounded-[10px] border-2 border-border bg-surface p-3">
              <input
                type="checkbox"
                name="makeDefault"
                defaultChecked={v?.makeDefault ?? false}
                className="size-5 shrink-0 accent-navy-700"
              />
              <span className="text-ink">{t.useAsDefault}</span>
            </label>
          ) : null}

          <Button type="submit" variant="cta" size="lg" block disabled={pending} aria-busy={pending}>
            {pending ? t.saving : t.save}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Field({
  id,
  name,
  label,
  error,
  children,
}: {
  id: string;
  name: string;
  label: string;
  error: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={`${id}-${name}`} className="block text-sm font-semibold text-ink">
        {label}
      </label>
      {children}
      {error}
    </div>
  );
}
