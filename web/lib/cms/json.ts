/*
 * JSON with object keys in a fixed order (AC-T09). MySQL stores JSON objects with its own key
 * order, so "is the draft the same as what is live?" compares these strings, not JSON.stringify.
 */

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)); // keys are unique
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export const sameJson = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);
