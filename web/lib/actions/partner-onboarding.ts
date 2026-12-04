"use server";

import { getSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";
import { setAvatar } from "@/lib/services/files";
import {
  removeMechanicDocument,
  setMechanicSkills,
  submitMechanicApplication,
  updateMechanicProfile,
  uploadMechanicDocument,
} from "@/lib/services/mechanics";

/*
 * Partner registration wizard (P3-T02, 08-screens §1.4). Each step saves straight to the
 * mechanic's draft application, so leaving and coming back resumes where they stopped
 * (`/partner/onboarding` sends them to the first incomplete step). Rules live in
 * lib/services/mechanics.ts; these only unpack the form.
 */

type Failure = { ok: false; code: ErrorCode | "generic" };
export type StepResult = { ok: true; next: string } | Failure;
export type DoneResult = { ok: true } | Failure;
export type UploadResult = { ok: true; fileId: string } | Failure;

function fail(error: unknown): Failure {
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

/** Step 3: which ID the photos show. A different kind than before removes the old ID photos. */
export async function saveIdKindAction(idKind: string): Promise<DoneResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await updateMechanicProfile(session.actor, { idKind });
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/** Step 3: one document photo (already compressed in the browser), uploaded as soon as it is taken. */
export async function uploadDocumentAction(formData: FormData): Promise<UploadResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    const bytes = await bytesOf(formData.get("file"));
    if (!bytes) return { ok: false, code: "VALIDATION" };
    const { fileId } = await uploadMechanicDocument(session.actor, String(formData.get("docType") ?? ""), bytes);
    return { ok: true, fileId };
  } catch (error) {
    return fail(error);
  }
}

/** Step 3: the optional certificate can be removed. */
export async function removeCertificateAction(): Promise<DoneResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await removeMechanicDocument(session.actor, "certificate");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Step 4: a UPI ID or a bank account — one replaces the other. "keep" moves on without
 * touching a saved bank account (its full number isn't stored, so it can't be sent back).
 */
export async function savePayoutAction(
  input:
    | { locale: string; method: "upi"; upiId: string }
    | { locale: string; method: "bank"; bankAccountName: string; bankAccountNumber: string; bankIfsc: string }
    | { locale: string; method: "keep" },
): Promise<StepResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    if (input.method === "upi") {
      await updateMechanicProfile(session.actor, { upiId: input.upiId, bankAccountName: null, bankAccountNumber: null, bankIfsc: null });
    } else if (input.method === "bank") {
      await updateMechanicProfile(session.actor, {
        upiId: null,
        bankAccountName: input.bankAccountName,
        bankAccountNumber: input.bankAccountNumber,
        bankIfsc: input.bankIfsc,
      });
    }
  } catch (error) {
    return fail(error);
  }
  return { ok: true, next: stepHref(input.locale, "review") };
}

/** Review: draft / rejected → pending_review. */
export async function submitApplicationAction(locale: string): Promise<StepResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await submitMechanicApplication(session.actor);
  } catch (error) {
    return fail(error);
  }
  return { ok: true, next: `/${isLocale(locale) ? locale : "en"}/partner` };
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
