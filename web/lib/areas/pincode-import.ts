import { CITIES, cityKeyOf } from "@/lib/catalog/cities";

/*
 * Staff's PIN code import (P4-T05, 09 §6.4): lines `pincode,city[,active]`. Pure: the caller
 * checks the staff member's cities and writes the rows.
 */

export const PINCODE_IMPORT_MAX_LINES = 2000;

/** An Indian PIN (same rule as lib/validation/address.ts, kept here so the admin page ships no zod). */
export const PIN_RE = /^[1-9][0-9]{5}$/;

export type PincodeRow = { pincode: string; city: string; isActive: boolean };
export type SkipReason = "pincode" | "city" | "active" | "repeat" | "columns";
export type Skipped = { line: number; reason: SkipReason };

const TRUE = new Set(["", "1", "yes", "y", "true", "on", "active"]);
const FALSE = new Set(["0", "no", "n", "false", "off", "inactive"]);

/** Splits one CSV line; a field may be in double quotes ("Begusarai"). */
function fields(line: string): string[] {
  return line.split(/[,;\t]/).map((f) => f.trim().replace(/^"(.*)"$/, "$1").trim());
}

/**
 * The rows to write and the lines left out (1-based line numbers). Blank lines and a header line
 * (its first field isn't digits, e.g. `pincode,city`) are ignored; a PIN given twice keeps the first.
 */
export function parsePincodeLines(text: string): { rows: PincodeRow[]; skipped: Skipped[]; tooMany: boolean } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const rows: PincodeRow[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  let counted = 0;

  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    if (!raw.trim()) continue;
    const [first = "", city = "", active = "", ...rest] = fields(raw);
    const pincode = first.replace(/\s+/g, "");
    if (index === 0 && !/^\d/.test(pincode)) continue; // header
    if (++counted > PINCODE_IMPORT_MAX_LINES) return { rows, skipped, tooMany: true };

    if (rest.some(Boolean)) skipped.push({ line, reason: "columns" });
    else if (!PIN_RE.test(pincode)) skipped.push({ line, reason: "pincode" });
    else if (!cityKeyOf(city)) skipped.push({ line, reason: "city" });
    else if (!TRUE.has(active.toLowerCase()) && !FALSE.has(active.toLowerCase())) skipped.push({ line, reason: "active" });
    else if (seen.has(pincode)) skipped.push({ line, reason: "repeat" });
    else {
      seen.add(pincode);
      const key = cityKeyOf(city);
      rows.push({ pincode, city: CITIES.find((c) => c.key === key)!.en, isActive: !FALSE.has(active.toLowerCase()) });
    }
  }
  return { rows, skipped, tooMany: false };
}
