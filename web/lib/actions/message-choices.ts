"use server";

import { getActiveSession } from "@/lib/auth/session";
import { readMessageChoices } from "@/lib/privacy/message-choices";
import { saveMessageChoices } from "@/lib/services/message-choices";

export type MessageChoicesState = { status: "idle" | "saved" | "error" };

/** Profile → Messages from GharCare → Save (P8-T01, guides/05 §5.2). */
export async function saveMessageChoicesAction(_prev: MessageChoicesState, formData: FormData): Promise<MessageChoicesState> {
  const session = await getActiveSession();
  if (!session) return { status: "error" };
  try {
    await saveMessageChoices(session.actor, readMessageChoices(formData));
  } catch (error) {
    console.error("[choices] save failed", error);
    return { status: "error" };
  }
  return { status: "saved" };
}
