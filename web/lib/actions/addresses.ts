"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth/session";
import { safeNextPath } from "@/lib/auth/next-url";
import { createAddress, deleteAddress, setDefaultAddress, updateAddress } from "@/lib/data/addresses";
import { isAppError } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";
import { addressErrors, addressInput, type AddressErrorKey, type AddressValues } from "@/lib/validation/address";
import { cityFromChoice, labelFromChoice } from "@/lib/address/display";

/*
 * Address screens (P1-T08). All checks live in lib/data/addresses.ts + the shared zod schema;
 * these actions only translate form fields and results.
 */

const FIELDS = [
  "labelChoice",
  "labelCustom",
  "line1",
  "area",
  "landmark",
  "cityChoice",
  "cityCustom",
  "pincode",
] as const;
type FormField = (typeof FIELDS)[number];

export type AddressFormState = {
  errors: Partial<Record<keyof AddressValues, AddressErrorKey>>;
  formError: "limit" | "notFound" | "location" | "generic" | null;
  /** What was submitted (React resets the form after an action; the form re-fills from this). */
  values?: Partial<Record<FormField, string>> & { makeDefault?: boolean };
};

function readContext(formData: FormData) {
  const raw = String(formData.get("locale") ?? "");
  const locale = isLocale(raw) ? raw : "en";
  return { locale, next: safeNextPath(formData.get("next")) };
}

/** A pin coordinate from a hidden field, or null when missing / not a number. */
function coordinate(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** New address (no `id`) or edit (`id`). On success goes to `next` or the address list. */
export async function saveAddressAction(_prev: AddressFormState, formData: FormData): Promise<AddressFormState> {
  const { locale, next } = readContext(formData);
  const session = await getActiveSession();
  if (!session) redirect(`/${locale}/login`);

  const values: NonNullable<AddressFormState["values"]> = {};
  for (const field of FIELDS) values[field] = String(formData.get(field) ?? "");
  values.makeDefault = formData.get("makeDefault") === "on";

  // P4-T03: the picker's pin (absent → an edit keeps the saved one).
  const lat = coordinate(formData.get("lat"));
  const lng = coordinate(formData.get("lng"));
  const parsed = addressInput.safeParse({
    label: labelFromChoice(values.labelChoice!, values.labelCustom!),
    line1: values.line1,
    area: values.area,
    landmark: values.landmark,
    city: cityFromChoice(values.cityChoice!, values.cityCustom!),
    pincode: values.pincode,
    ...(lat !== null && lng !== null ? { lat, lng } : {}),
  });
  if (!parsed.success) return { errors: addressErrors(parsed.error), formError: null, values };

  const id = formData.get("id");
  // P4-T04: a pin is required unless the picker had no map (05 §4 mitigation 8).
  const requirePin = formData.get("pinUnavailable") !== "1";
  try {
    if (typeof id === "string" && id) {
      await updateAddress(session.actor, id, parsed.data, { requirePin });
      if (values.makeDefault) await setDefaultAddress(session.actor, id);
    } else {
      await createAddress(session.actor, parsed.data, { makeDefault: values.makeDefault, requirePin });
    }
  } catch (error) {
    const code = isAppError(error) ? error.code : null;
    const formError = code === "LIMIT_REACHED" ? "limit" : code === "NOT_FOUND" ? "notFound" : code === "LOCATION_REQUIRED" ? "location" : "generic";
    if (formError === "generic") console.error("saveAddress failed", error);
    return { errors: {}, formError, values };
  }
  redirect(next ?? `/${locale}/app/addresses`);
}

/** "Set as default" button on an address card. */
export async function setDefaultAddressAction(formData: FormData): Promise<void> {
  const session = await getActiveSession();
  const id = formData.get("id");
  if (!session || typeof id !== "string") return;
  try {
    await setDefaultAddress(session.actor, id);
  } catch {
    // Deleted in another tab: the refreshed list shows the truth.
  }
  refresh();
}

/** Confirmed delete from the card's dialog. */
export async function deleteAddressAction(formData: FormData): Promise<void> {
  const session = await getActiveSession();
  const id = formData.get("id");
  if (!session || typeof id !== "string") return;
  try {
    await deleteAddress(session.actor, id);
  } catch {
    // Already gone.
  }
  refresh();
}
