"use server";

import { draftMode, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/config";
import { getDatabaseUrl } from "@/lib/db/env";
import { getSession } from "@/lib/auth/session";
import { deleteOwnPushSubscription } from "@/lib/data/notifications";
import { isLocale } from "@/lib/i18n/config";

/**
 * Sign out (P1-T05): deletes the session row and clears the auth cookies (`nextCookies()`
 * writes them in actions), then goes to the home page. Safe to call twice. With `pushEndpoint`
 * (this phone's push subscription, P6-T02) it first removes that subscription, so a signed-out
 * phone stops getting this user's notifications.
 */
export async function signOutAction(formData: FormData): Promise<void> {
  const raw = String(formData.get("locale") ?? "");
  const locale = isLocale(raw) ? raw : "en";
  if (getDatabaseUrl()) {
    const endpoint = formData.get("pushEndpoint");
    if (typeof endpoint === "string" && endpoint) {
      const session = await getSession();
      if (session) await deleteOwnPushSubscription(session.actor, endpoint).catch(() => false);
    }
    try {
      await getAuth().api.signOut({ headers: await headers() });
    } catch {
      // No session (already signed out / expired): nothing to clear.
    }
  }
  // Website preview ends with the staff member's session (P8-T05): the next person on this
  // browser sees only published content.
  const preview = await draftMode();
  if (preview.isEnabled) preview.disable();
  // "Use another account" on the add-number step goes back to the sign-in screen (P8-T16).
  redirect(formData.get("then") === "login" ? `/${locale}/login` : `/${locale}`);
}
