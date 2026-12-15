"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { getAuth } from "@/lib/auth/config";
import { postLoginPath } from "@/lib/auth/next-url";
import { deleteOwnAccount, restoreOwnAccount } from "@/lib/services/account-deletion";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { isLocale } from "@/lib/i18n/config";

/*
 * Delete my account / Restore my account (P8-T02, guides/05 §5.1). Plain form posts: they work
 * without JavaScript. The service checks everything again; these only map the answer to a screen.
 */

export type DeleteAccountState = { code: ErrorCode | null };

function localeOf(formData: FormData) {
  const raw = String(formData.get("locale") ?? "");
  return isLocale(raw) ? raw : "en";
}

/** Clears this browser's session cookie (the service already deleted every session row). */
async function clearCookie() {
  try {
    await getAuth().api.signOut({ headers: await headers() });
  } catch {
    // Nothing to clear.
  }
}

export async function deleteAccountAction(_prev: DeleteAccountState, formData: FormData): Promise<DeleteAccountState> {
  const locale = localeOf(formData);
  if (formData.get("understand") !== "yes") return { code: "VALIDATION" };
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  try {
    await deleteOwnAccount(session.actor);
  } catch (error) {
    if (isAppError(error)) return { code: error.code };
    throw error;
  }
  await clearCookie();
  redirect(`/${locale}/account-deleted`);
}

export async function restoreAccountAction(formData: FormData): Promise<void> {
  const locale = localeOf(formData);
  const session = await getSession();
  if (!session) redirect(`/${locale}/login`);
  await restoreOwnAccount(session.actor);
  redirect(postLoginPath({ ...session.profile, deletedAt: null }, locale, null));
}
