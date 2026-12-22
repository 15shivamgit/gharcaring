import type { ScrapLine, ScrapRate } from "@/lib/db/schema";

/*
 * Scrap pickup arithmetic (P8-T18, 06 §16). Pure and zod-free: the partner's weigh screen shows
 * the same amounts the server saves. Weights are whole grams; money whole paise.
 */

export const SCRAP_MAX_LINES = 30;
export const SCRAP_MAX_GRAMS = 2_000_000; // 2,000 kg a line
export const SCRAP_MAX_PIECES = 100;
export const SCRAP_MAX_TOTAL_PAISE = 10_000_000; // ₹1,00,000
export const SCRAP_NOTE_MAX = 500;
export const SCRAP_DECLINE_REASON_MAX = 300;

/** "12.5" / "12,5" / "0.250" kg → grams (≤ 3 decimals); anything else → null. */
export function kgToGrams(text: string): number | null {
  const s = text.trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(s)) return null;
  const [whole = "0", frac = ""] = s.split(".");
  return Number(whole) * 1000 + Number(frac.padEnd(3, "0"));
}

/** 12500 → "12.5" (no trailing zeros). */
export function gramsToKg(grams: number): string {
  const whole = Math.floor(grams / 1000);
  const frac = String(grams % 1000).padStart(3, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

/** Paise for `qty` (grams for kg, count for pieces) at `perUnit` paise. */
export function amountFor(unit: ScrapRate["unit"], perUnit: number, qty: number): number {
  return unit === "kg" ? Math.round((perUnit * qty) / 1000) : perUnit * qty;
}

export function validQty(unit: ScrapRate["unit"], qty: number): boolean {
  return Number.isInteger(qty) && qty >= 1 && qty <= (unit === "kg" ? SCRAP_MAX_GRAMS : SCRAP_MAX_PIECES);
}

export type ScrapPricing = { items: ScrapLine[]; totalPaise: number; marginPaise: number };

/**
 * The offer from the category's buying rates: every key must be a published rate, once, with a
 * valid quantity; the total stays within the limit. null when anything is off (→ SCRAP_INVALID).
 */
export function priceScrap(rates: readonly ScrapRate[], lines: readonly { key: string; qty: number }[]): ScrapPricing | null {
  if (lines.length < 1 || lines.length > SCRAP_MAX_LINES) return null;
  const byKey = new Map(rates.map((r) => [r.key, r]));
  const seen = new Set<string>();
  const items: ScrapLine[] = [];
  for (const line of lines) {
    const rate = byKey.get(line.key);
    if (!rate || seen.has(line.key) || !validQty(rate.unit, line.qty)) return null;
    seen.add(line.key);
    items.push({
      key: rate.key,
      en: rate.en,
      hi: rate.hi,
      unit: rate.unit,
      qty: line.qty,
      rate_paise: rate.rate_paise,
      margin_paise: rate.margin_paise,
      amount_paise: amountFor(rate.unit, rate.rate_paise, line.qty),
      margin_amount_paise: amountFor(rate.unit, rate.margin_paise, line.qty),
    });
  }
  const totalPaise = items.reduce((sum, i) => sum + i.amount_paise, 0);
  if (totalPaise > SCRAP_MAX_TOTAL_PAISE) return null;
  return { items, totalPaise, marginPaise: items.reduce((sum, i) => sum + i.margin_amount_paise, 0) };
}

/** Total weight of the kg lines, in grams (the ledger note "on 12.5 kg"). */
export function totalGrams(items: readonly Pick<ScrapLine, "unit" | "qty">[]): number {
  return items.reduce((sum, i) => sum + (i.unit === "kg" ? i.qty : 0), 0);
}
