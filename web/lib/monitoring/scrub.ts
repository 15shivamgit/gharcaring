/*
 * Error reports never carry personal data (guides/05 §2, P8-T08): phone numbers, e-mail addresses,
 * coordinates, 6-digit numbers (OTPs, PIN codes) and long tokens are masked in every string, and
 * values under personal or secret-looking keys are dropped. Query strings are cut from addresses.
 */

const PATTERNS: [RegExp, string][] = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/(?:\+?91[\s-]?)?(?<![\d.])[6-9]\d{4}[\s-]?\d{5}(?![\d.])/g, "[phone]"],
  [/-?\d{1,3}\.\d{4,}/g, "[coord]"],
  [/(?<![\d.])\d{6}(?![\d.])/g, "[number]"],
  [/[A-Za-z0-9_\-+=]{40,}/g, "[secret]"],
];

/** Keys (by their ending, case and separators ignored) whose values are personal or secret. */
const PRIVATE_ENDINGS = ["phone", "mobile", "email", "address", "line", "landmark", "pincode", "lat", "lng", "latitude", "longitude", "otp", "token", "secret", "password", "cookie", "authorization", "name", "ip"];
const isPrivateKey = (key: string) => {
  const k = key.toLowerCase().replace(/[^a-z]/g, "");
  return PRIVATE_ENDINGS.some((end) => k.endsWith(end));
};

export function scrubText(text: string): string {
  let out = text;
  for (const [pattern, mask] of PATTERNS) out = out.replace(pattern, mask);
  return out;
}

/** A path without its query or fragment, masked. */
export function scrubPath(path: string): string {
  return scrubText(path.split(/[?#]/)[0]!);
}

/** A copy with private keys dropped and every string masked (depth and size capped). */
export function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrubText(value.slice(0, 2000));
  if (value === null || typeof value !== "object") return value;
  if (depth >= 4) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrubValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value).slice(0, 30)) out[key] = isPrivateKey(key) ? "[private]" : scrubValue(v, depth + 1);
  return out;
}
