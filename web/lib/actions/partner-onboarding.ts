"use server";

import { getSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";
import { setAvatar } from "@/lib/services/files";
import { setMechanicSkills, updateMechanicProfile, uploadMechanicDocument } from "@/lib/services/mechanics";

/*
 * Partner registration wizard (P3-T02, 08-screens §1.4). Each step saves straight to the
 * mechanic's draft application, so leaving and coming back resumes where they stopped
 * (`/partner/onboarding` sends them to the first incomplete step). Rules live in
 * lib/services/mechanics.ts; these only unpack the form.
 */

export type StepResult = { ok: true; next: string } | { ok: false; code: ErrorCode | "generic" };

function fail(error: unknown): StepResult {
  if (isAppError(error)) return { ok: false, code: error.code };
  console.error("[partner-onboarding]", error instanceof Error ? error.message : error);
  return { ok: false, code: "generic" };
}

function stepHref(locale: unknown, step: string): string {
  return `/${isLocale(String(locale)) ? String(locale) : "en"}/partner/onboarding/${step}`;
}

async function bytesOf(value: FormDataEntryValue | null): Promise<Uint8Array | null> {
  if (!(value instanceof Blob) || value.size === 0) return null;
  return new Uint8Array(await value.arrayBuffer());
}

/**
 * Step 1: name, experience, languages, and the selfie. The selfie is stored twice: privately as
 * the `selfie` document staff match against the ID, and as the profile photo customers see.
 */
export async function savePersonalStepAction(formData: FormData): Promise<StepResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await updateMechanicProfile(session.actor, {
      fullName: String(formData.get("fullName") ?? ""),
      experienceYears: Number(formData.get("experienceYears")),
      languages: formData.getAll("languages").map(String),
    });
    const selfie = await bytesOf(formData.get("selfie"));
    const avatar = await bytesOf(formData.get("avatar"));
    if (selfie) await uploadMechanicDocument(session.actor, "selfie", selfie);
    if (avatar) await setAvatar(session.actor, avatar);
  } catch (error) {
    return fail(error);
  }
  return { ok: true, next: stepHref(formData.get("locale"), "skills") };
}

/** Step 2: skills, base city and how far they travel. */
export async function saveSkillsStepAction(input: {
  locale: string;
  categoryIds: string[];
  baseCity: string;
  serviceRadiusKm: number;
}): Promise<StepResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await updateMechanicProfile(session.actor, { baseCity: input.baseCity, serviceRadiusKm: input.serviceRadiusKm });
    await setMechanicSkills(session.actor, input.categoryIds);
  } catch (error) {
    return fail(error);
  }
  return { ok: true, next: stepHref(input.locale, "documents") };
}
