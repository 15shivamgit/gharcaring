import "server-only";
import type { Actor } from "@/lib/auth/actor";
import { readConsentValue } from "@/lib/data/cms";
import { updateOwnProfile } from "@/lib/data/profiles";
import { AppError } from "@/lib/errors";
import { consentAudience, currentConsentVersion, parseConsentState, type ConsentAudience } from "@/lib/legal/consent";

/*
 * Accepting the privacy notice and terms (AC-T11, 09 §7.3 "Re-consent"): the version stored on the
 * profile is always the current one for the user's audience, read from MySQL now (not the cache).
 */

/** The version a new or returning user of this audience accepts now. */
export async function currentVersionFor(audience: ConsentAudience): Promise<string> {
  return currentConsentVersion(parseConsentState(await readConsentValue()), audience);
}

/** "I agree" on the re-consent sheet: customers and partners only. */
export async function acceptConsent(actor: Actor): Promise<{ version: string }> {
  const audience = consentAudience(actor.role);
  if (!audience) throw new AppError("FORBIDDEN");
  const version = await currentVersionFor(audience);
  await updateOwnProfile(actor, { consentVersion: version });
  return { version };
}
