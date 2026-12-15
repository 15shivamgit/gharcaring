"use server";

import { refresh } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { acceptConsent } from "@/lib/services/consent";
import type { MessageChoices } from "@/lib/privacy/message-choices";

/**
 * "I agree" on the re-consent sheet (AC-T11): stores the message choices (P8-T01) and the current
 * version, then the page reloads its data.
 */
export async function acceptConsentAction(choices: MessageChoices): Promise<{ ok: boolean }> {
  const session = await getSession();
  if (!session) return { ok: false };
  try {
    await acceptConsent(session.actor, choices);
  } catch (error) {
    console.error("[consent] accept failed", error);
    return { ok: false };
  }
  refresh();
  return { ok: true };
}
