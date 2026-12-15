"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { postLoginPath, safeNextPath } from "@/lib/auth/next-url";
import { setRole } from "@/lib/services/profiles";
import { updateOwnProfile } from "@/lib/data/profiles";
import { consentAudience } from "@/lib/legal/consent";
import { currentVersionFor } from "@/lib/services/consent";
import { saveMessageChoices } from "@/lib/services/message-choices";
import { readMessageChoices } from "@/lib/privacy/message-choices";
import { isAppError } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";

export type OnboardingState = {
  error: "nameRequired" | "consentRequired" | "partnersPaused" | "generic" | null;
  /**
   * What the user submitted. React 19 resets a form after its action runs, so the form uses
   * these as default values — otherwise a consent error would also wipe the typed name.
   */
  values?: { fullName: string; consent: boolean; marketing: boolean; whatsapp: boolean };
};

/** Locale + next come from hidden fields (actions can't read root params); both are validated. */
function readContext(formData: FormData) {
  const raw = String(formData.get("locale") ?? "");
  const locale = isLocale(raw) ? raw : "en";
  const next = safeNextPath(formData.get("next"));
  return { locale, next };
}

/** Role page: one form, two submit buttons (`role=customer|mechanic`). */
export async function chooseRoleAction(
  _prev: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const { locale, next } = readContext(formData);
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);

  let profile = session.profile;
  try {
    profile = await setRole(session.actor, formData.get("role"));
  } catch (error) {
    // Partner sign-ups paused by staff (AC-T07).
    if (isAppError(error) && error.code === "PARTNER_SIGNUPS_PAUSED") return { error: "partnersPaused" };
    // Already set (double tap / second tab): just move on with the stored role.
    if (!(isAppError(error) && error.code === "ROLE_ALREADY_SET")) return { error: "generic" };
  }
  redirect(postLoginPath(profile, locale, next));
}

/** Profile page: full name + consent (guides/05 §5). */
export async function saveProfileAction(
  _prev: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const { locale, next } = readContext(formData);
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);

  const fullName = String(formData.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  const consent = formData.get("consent") === "on";
  const choices = readMessageChoices(formData);
  const values = { fullName, consent, ...choices };
  if (fullName.length < 2 || fullName.length > 120) return { error: "nameRequired", values };
  if (!consent) return { error: "consentRequired", values };

  const audience = consentAudience(session.profile.role);
  let profile;
  try {
    // The optional message choices first (P8-T01): if they fail, the step stays and nothing moved on.
    if (audience) await saveMessageChoices(session.actor, choices);
    // The language they onboarded in becomes their saved preference (FR-A-03).
    profile = await updateOwnProfile(session.actor, {
      fullName,
      // The current notice for their app (a CMS re-consent publish may have moved it on, AC-T11).
      consentVersion: await currentVersionFor(audience ?? "customer"),
      preferredLocale: locale,
    });
  } catch {
    return { error: "generic", values };
  }
  redirect(postLoginPath(profile, locale, next));
}
