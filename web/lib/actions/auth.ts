"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/config";
import { getDatabaseUrl } from "@/lib/db/env";
import { isLocale } from "@/lib/i18n/config";

/**
 * Sign out (P1-T05): deletes the session row and clears the auth cookies (`nextCookies()`
 * writes them in actions), then goes to the home page. Safe to call twice.
 */
export async function signOutAction(formData: FormData): Promise<void> {
  const raw = String(formData.get("locale") ?? "");
  const locale = isLocale(raw) ? raw : "en";
  if (getDatabaseUrl()) {
    try {
      await getAuth().api.signOut({ headers: await headers() });
    } catch {
      // No session (already signed out / expired): nothing to clear.
    }
  }
  redirect(`/${locale}`);
}
