"use server";

import { getSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";
import { startAssistedOnboarding } from "@/lib/services/assisted-onboarding";

/*
 * Assisted partner onboarding (P3-T14): the start screen. Opens the wizard for this mechanic, or
 * — when their application is already submitted or approved — their partner page.
 */

export type StartOnboardingResult = { ok: true; href: string } | { ok: false; code: ErrorCode | "generic" };

export async function startAssistedOnboardingAction(input: {
  locale: string;
  phone: string;
  fullName: string;
  verbalConsent: boolean;
}): Promise<StartOnboardingResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  const base = `/${isLocale(input.locale) ? input.locale : "en"}/admin/partners`;
  try {
    const started = await startAssistedOnboarding(session.actor, { phone: input.phone, fullName: input.fullName, verbalConsent: input.verbalConsent });
    return { ok: true, href: started.editable ? `${base}/new/${started.mechanicId}` : `${base}/${started.mechanicId}?existing=1` };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-onboarding]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}
