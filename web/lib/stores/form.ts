import type { Store } from "@/lib/db/schema/stores";
import type { Weekday } from "@/lib/db/schema/enums";

/** The admin store form's values (P3-T15): text inputs as typed, hours split out. */
export type StoreFormValues = {
  name: string;
  city: string;
  address: string;
  phone: string;
  open: string;
  close: string;
  closed: Weekday[];
  lat: string;
  lng: string;
  isActive: boolean;
};

export const EMPTY_STORE_FORM: StoreFormValues = {
  name: "",
  city: "",
  address: "",
  phone: "",
  open: "09:00",
  close: "19:00",
  closed: [],
  lat: "",
  lng: "",
  isActive: true,
};

export function storeToForm(s: Store): StoreFormValues {
  return {
    name: s.name,
    city: s.city,
    address: s.address,
    phone: s.phone?.replace(/^\+91/, "") ?? "",
    open: s.openingHours.open,
    close: s.openingHours.close,
    closed: s.openingHours.closed,
    lat: s.lat === null ? "" : String(s.lat),
    lng: s.lng === null ? "" : String(s.lng),
    isActive: s.isActive,
  };
}
