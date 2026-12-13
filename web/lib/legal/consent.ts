import { z } from "zod";

/**
 * Version of the privacy notice users accept at sign-up (guides/05 §5), until a legal page is
 * published from the CMS with "Requires users to re-accept" (AC-T11, 09 §7.3). Profiles store the
 * version they accepted.
 */
export const CONSENT_VERSION = "2026-12-01";

/** The `cms_settings` row holding the bumps. */
export const CONSENT_SETTINGS_KEY = "consent";

/** Who is asked: customers, or partners (technicians), who also accept the partner terms. */
export type ConsentAudience = "customer" | "partner";

/** Who a role is asked as: customers and partners; staff aren't asked. */
export function consentAudience(role: string | null): ConsentAudience | null {
  if (role === "customer") return "customer";
  if (role === "mechanic") return "partner";
  return null;
}

/** One "Requires users to re-accept" publish: the new version and the page that changed. */
export type ConsentBump = { version: string; slug: string; partnersOnly: boolean };
export type ConsentState = { bumps: ConsentBump[] };

/** The bumps kept in `cms_settings.consent` (newest last). */
export const CONSENT_BUMPS_KEPT = 20;

const bump = z.object({ version: z.string().min(1).max(20), slug: z.string().min(1).max(80), partnersOnly: z.boolean() });
const state = z.object({ bumps: z.array(bump) });

/** The stored `consent` row, or no bumps when it is missing or malformed. */
export function parseConsentState(value: unknown): ConsentState {
  const parsed = state.safeParse(value);
  return parsed.success ? parsed.data : { bumps: [] };
}

/** A version from the publish time: `2026-12-13T10:15:30Z` (20 characters, sorts by time). */
export function consentVersionAt(now: Date): string {
  return now.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The version for a bump now: the publish time, or one second after the newest bump (versions never repeat). */
export function nextConsentVersion(s: ConsentState, now: Date): string {
  const at = consentVersionAt(now);
  const last = s.bumps.at(-1)?.version;
  if (!last || at > last) return at;
  const lastTime = Date.parse(last);
  return consentVersionAt(new Date((Number.isNaN(lastTime) ? now.getTime() : lastTime) + 1000));
}

/** The state after a re-consent publish of `slug` (the oldest bumps dropped). */
export function withBump(current: ConsentState, next: ConsentBump): ConsentState {
  return { bumps: [...current.bumps, next].slice(-CONSENT_BUMPS_KEPT) };
}

const forAudience = (s: ConsentState, audience: ConsentAudience) => s.bumps.filter((b) => audience === "partner" || !b.partnersOnly);

/** The version the audience must have accepted. */
export function currentConsentVersion(s: ConsentState, audience: ConsentAudience): string {
  return forAudience(s, audience).at(-1)?.version ?? CONSENT_VERSION;
}

/**
 * The pages changed since the version the user accepted (each once, newest first), or null when
 * they are up to date. A user with no version is asked about every change; with no change since
 * sign-up (no bump yet) nobody is asked.
 */
export function pagesToAccept(s: ConsentState, audience: ConsentAudience, accepted: string | null): string[] | null {
  if (accepted === currentConsentVersion(s, audience)) return null;
  const changed = forAudience(s, audience).filter((b) => accepted === null || b.version > accepted);
  return changed.length ? [...new Set(changed.map((b) => b.slug).reverse())] : null;
}
