"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { createArea, updateArea } from "@/lib/data/areas";
import { importPincodes, setPincodeActive, type ImportSkip } from "@/lib/data/pincodes";
import { SERVICE_PINCODES_TAG } from "@/lib/areas/cached";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Cities & areas (P4-T05, 09 §6.4): the area form, a PIN's on / off switch and the PIN import.
 * Each writes through lib/data (permission in the city, audit row). PIN changes expire the public
 * PIN check's cache at once.
 */

export type SaveAreaResult = { ok: true; id: string } | { ok: false; code: ErrorCode; fields?: Record<string, string> };

export const saveAreaAction = adminAction("areas.edit", async (actor, id: unknown, form: unknown): Promise<SaveAreaResult> => {
  try {
    const area = typeof id === "string" && id ? await updateArea(actor, id, form) : await createArea(actor, form);
    refresh();
    return { ok: true, id: area.id };
  } catch (error) {
    if (isAppError(error)) {
      return { ok: false, code: error.code, fields: error.code === "VALIDATION" ? (JSON.parse(error.message) as Record<string, string>) : undefined };
    }
    throw error;
  }
});

export type PincodeSwitchResult = { ok: true } | { ok: false; code: ErrorCode };

export const setPincodeActiveAction = adminAction("areas.edit", async (actor, pincode: unknown, isActive: unknown): Promise<PincodeSwitchResult> => {
  if (typeof pincode !== "string" || typeof isActive !== "boolean") return { ok: false, code: "VALIDATION" };
  try {
    await setPincodeActive(actor, pincode, isActive);
    expireTags(SERVICE_PINCODES_TAG);
    refresh();
    return { ok: true };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    throw error;
  }
});

export type ImportPincodesResult = { ok: true; added: number; updated: number; skipped: ImportSkip[] } | { ok: false; code: "VALIDATION" | "TOO_MANY" };

export const importPincodesAction = adminAction("areas.edit", async (actor, text: unknown): Promise<ImportPincodesResult> => {
  if (typeof text !== "string" || !text.trim() || text.length > 200_000) return { ok: false, code: "VALIDATION" };
  try {
    const result = await importPincodes(actor, text);
    if (result.added || result.updated) {
      expireTags(SERVICE_PINCODES_TAG);
      refresh();
    }
    return { ok: true, ...result };
  } catch (error) {
    if (isAppError(error) && error.code === "VALIDATION") return { ok: false, code: "TOO_MANY" };
    throw error;
  }
});
