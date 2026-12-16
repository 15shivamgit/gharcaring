"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getActiveSession } from "@/lib/auth/session";
import { safeNextPath, withLocale } from "@/lib/auth/next-url";
import { updateOwnProfile } from "@/lib/data/profiles";
import { setAvatar } from "@/lib/services/files";
import { isAppError } from "@/lib/errors";
import { isLocale, LOCALE_COOKIE, type Locale } from "@/lib/i18n/config";
import { AVATAR_MAX_BYTES } from "@/lib/files/limits";

/*
 * Profile screen actions (P1-T06). Used by the customer profile now and the partner profile
 * later, so they work for any signed-in role. Every change goes through lib/data or
 * lib/services with the session's actor.
 */

export type NameState = {
  status: "idle" | "saved" | "error";
  /** Submitted value, kept so React's post-action form reset doesn't wipe it. */
  fullName?: string;
};

export async function updateNameAction(_prev: NameState, formData: FormData): Promise<NameState> {
  const session = await getActiveSession();
  if (!session) return { status: "error" };
  const fullName = String(formData.get("fullName") ?? "").trim().replace(/\s+/g, " ");
  if (fullName.length < 2 || fullName.length > 120) return { status: "error", fullName };
  try {
    await updateOwnProfile(session.actor, { fullName });
  } catch {
    return { status: "error", fullName };
  }
  refresh();
  return { status: "saved", fullName };
}

const YEAR = 60 * 60 * 24 * 365;

async function rememberLocale(locale: Locale) {
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: YEAR, sameSite: "lax" });
}

/**
 * Language buttons on the profile screen (`preferredLocale=en|hi`): saves the preference on the
 * profile (follows the user to other devices) and in the cookie, then reloads the same page in
 * that language. Plain form post, works without JavaScript.
 */
export async function setLanguageAction(formData: FormData): Promise<void> {
  const raw = String(formData.get("preferredLocale") ?? "");
  const path = safeNextPath(formData.get("path")) ?? "/en";
  if (!isLocale(raw)) redirect(path);

  const session = await getActiveSession();
  if (session) await updateOwnProfile(session.actor, { preferredLocale: raw, localeChosen: true });
  await rememberLocale(raw);
  redirect(withLocale(path, raw));
}

/**
 * The partner app's first-launch language picker (FR-M-17, P3-T12): `preferredLocale=en|hi` from
 * one of two submit buttons. Saves it on the profile (asked once) and in the cookie, then opens
 * the partner home in that language. Plain form post, works without JavaScript.
 */
export async function choosePartnerLanguageAction(formData: FormData): Promise<void> {
  const raw = String(formData.get("preferredLocale") ?? "");
  const session = await getActiveSession();
  if (!session) redirect(`/${isLocale(raw) ? raw : "en"}/login`);
  if (!isLocale(raw)) redirect("/en/partner/language");
  await updateOwnProfile(session.actor, { preferredLocale: raw, localeChosen: true });
  await rememberLocale(raw);
  redirect(`/${raw}/partner`);
}

/**
 * Called by the top-bar language toggle inside the signed-in apps, so switching there is
 * remembered on the profile too (FR-A-03). Fire-and-forget; the toggle navigates by itself.
 */
export async function savePreferredLocaleAction(locale: unknown): Promise<void> {
  if (typeof locale !== "string" || !isLocale(locale)) return;
  const session = await getActiveSession();
  if (!session || session.profile.preferredLocale === locale) return;
  await updateOwnProfile(session.actor, { preferredLocale: locale, localeChosen: true });
}

export type AvatarResult = { ok: true } | { ok: false; error: "tooLarge" | "type" | "generic" };

/** Upload of the already cropped + compressed photo (components/profile/avatar-picker.tsx). */
export async function uploadAvatarAction(formData: FormData): Promise<AvatarResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, error: "generic" };

  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "type" };
  // Cheap check before reading the body; setAvatar re-checks the real byte count.
  if (file.size > AVATAR_MAX_BYTES) return { ok: false, error: "tooLarge" };

  try {
    await setAvatar(session.actor, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (isAppError(error) && error.code === "FILE_TOO_LARGE") return { ok: false, error: "tooLarge" };
    if (isAppError(error) && error.code === "FILE_TYPE_NOT_ALLOWED") return { ok: false, error: "type" };
    console.error("avatar upload failed", error);
    return { ok: false, error: "generic" };
  }
  refresh();
  return { ok: true };
}
