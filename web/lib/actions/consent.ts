"use server";

import { refresh } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { acceptConsent } from "@/lib/services/consent";

/** "I agree" on the re-consent sheet (AC-T11): stores the current version, then the page reloads its data. */
export async function acceptConsentAction(): Promise<{ ok: boolean }> {
  const session = await getSession();
  if (!session) return { ok: false };
  try {
    await acceptConsent(session.actor);
  } catch (error) {
    console.error("[consent] accept failed", error);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}
