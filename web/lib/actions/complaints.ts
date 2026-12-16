"use server";

import { getActiveSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { MAX_COMPLAINT_PHOTOS } from "@/lib/complaints/rules";
import { raiseComplaint } from "@/lib/services/complaints";

export type ComplaintActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic"; field?: string };

/**
 * "Report a problem" (P8-T03, 06 §15): the category, what happened and up to 3 photos (compressed
 * in the browser) for the signed-in customer's booking. The service checks everything again.
 */
export async function raiseComplaintAction(formData: FormData): Promise<ComplaintActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };
  try {
    const photos = formData
      .getAll("photos")
      .filter((v): v is File => v instanceof File && v.size > 0)
      .slice(0, MAX_COMPLAINT_PHOTOS + 1);
    const bytes = await Promise.all(photos.map(async (p) => new Uint8Array(await p.arrayBuffer())));
    await raiseComplaint(session.actor, text("bookingId"), { category: text("category"), description: text("description") }, bytes);
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "VALIDATION" && error.message ? { field: error.message } : {}) };
    console.error("[complaints] raise failed", error);
    return { ok: false, code: "generic" };
  }
}
