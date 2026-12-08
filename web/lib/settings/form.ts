import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { SETTINGS, type SettingKey, type Settings } from "./registry";

/*
 * The admin Settings form's values (P4-T10). Inputs hold text; these turn stored values into form
 * fields and back, and work out which keys changed. Pure, unit-tested. The server validates again.
 */

export type Weights = Settings["dispatch_score_weights"];
export type FieldValue = string | boolean | TimeSlot[] | string[] | Record<keyof Weights, string> | { en: string; hi: string };
export type SettingsFormValues = { [K in SettingKey]: FieldValue };

const WEIGHT_KEYS = ["distance", "rating", "acceptance", "inHouse"] as const;

/** "49" for 4900 paise; "49.5" for 4950. */
const rupees = (paise: number) => String(Math.round(paise) / 100);

/** A typed number, or NaN for empty / not a number (the schema then refuses it). */
const num = (text: string) => (text.trim() === "" ? Number.NaN : Number(text.trim()));

/** 10 digits (spaces and dashes allowed) → +91…; "91" + 10 digits → +91…; empty stays empty. */
export function normalizePhone(text: string): string {
  const compact = text.replace(/[\s-]/g, "");
  if (/^\d{10}$/.test(compact)) return `+91${compact}`;
  if (/^91\d{10}$/.test(compact)) return `+${compact}`;
  return compact;
}

export function toFormValues(settings: Settings): SettingsFormValues {
  const out = {} as Record<SettingKey, FieldValue>;
  for (const key of Object.keys(SETTINGS) as SettingKey[]) {
    const value = settings[key] as unknown;
    switch (SETTINGS[key].input) {
      case "int":
      case "number":
        out[key] = String(value);
        break;
      case "money":
        out[key] = rupees(value as number);
        break;
      case "boolean":
        out[key] = Boolean(value);
        break;
      case "phone":
      case "text":
        out[key] = String(value);
        break;
      case "slots":
        out[key] = [...(value as TimeSlot[])];
        break;
      case "weights":
        out[key] = Object.fromEntries(WEIGHT_KEYS.map((w) => [w, String((value as Weights)[w])])) as Record<keyof Weights, string>;
        break;
      case "localizedText":
        out[key] = { ...(value as { en: string; hi: string }) };
        break;
      case "cities":
        out[key] = [...(value as string[])];
        break;
    }
  }
  return out as SettingsFormValues;
}

/** What the server gets for one key (it checks the schema again). */
export function fromFormValue(key: SettingKey, field: FieldValue): unknown {
  switch (SETTINGS[key].input) {
    case "int":
    case "number":
      return num(field as string);
    case "money": {
      const r = num(field as string);
      return Number.isNaN(r) ? r : Math.round(r * 100);
    }
    case "boolean":
      return field as boolean;
    case "phone":
      return normalizePhone(field as string);
    case "text":
      return (field as string).trim();
    case "slots":
      return timeSlots.filter((s) => (field as TimeSlot[]).includes(s)); // the usual order
    case "weights": {
      const w = field as Record<keyof Weights, string>;
      return Object.fromEntries(WEIGHT_KEYS.map((k) => [k, num(w[k])]));
    }
    case "localizedText": {
      const t = field as { en: string; hi: string };
      return { en: t.en.trim(), hi: t.hi.trim() };
    }
    case "cities":
      return [...new Set(field as string[])].sort((a, b) => a.localeCompare(b)); // one order, so "unchanged" compares equal
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The keys whose form value differs from what was loaded, as `{ from, to }` for saveSettings. */
export function changedSettings(loaded: Settings, form: SettingsFormValues): Partial<Record<SettingKey, { from: unknown; to: unknown }>> {
  const changes: Partial<Record<SettingKey, { from: unknown; to: unknown }>> = {};
  for (const key of Object.keys(SETTINGS) as SettingKey[]) {
    const to = fromFormValue(key, form[key]);
    // NaN never equals anything, so a cleared number field always counts as a change (and fails).
    if (typeof to === "number" && Number.isNaN(to)) changes[key] = { from: loaded[key], to: null };
    else if (!same(to, loaded[key])) changes[key] = { from: loaded[key], to };
  }
  return changes;
}
