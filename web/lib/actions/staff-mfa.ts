"use server";

import { headers } from "next/headers";
import { getAuth } from "@/lib/auth/config";
import { getSession } from "@/lib/auth/session";
import { cleanCode, totpKeyFromUri } from "@/lib/auth/mfa-rules";
import { completeMfaEnrolment } from "@/lib/services/staff-mfa";

/*
 * Staff two-step sign-in enrolment (P8-T04, guides/05 §4.1), for a signed-in admin whose account has
 * no authenticator yet. Start makes a new key and 10 backup codes (the two-factor plugin, encrypted
 * in MySQL); confirm checks the first code, turns the step on, swaps this session for one that passed
 * it and ends every other session.
 */

export type MfaStartResult = { ok: true; key: string; uri: string; backupCodes: string[] } | { ok: false; code: MfaErrorCode };
export type MfaConfirmResult = { ok: true } | { ok: false; code: MfaErrorCode };
export type MfaErrorCode = "UNAUTHENTICATED" | "NOT_ALLOWED" | "MFA_CODE_INVALID" | "MFA_RESTART" | "generic";

async function enrollingSession() {
  const current = await getSession();
  if (!current) return { error: "UNAUTHENTICATED" as const };
  if (current.profile.role !== "admin" || current.mfa !== "enrol") return { error: "NOT_ALLOWED" as const };
  return { current };
}

const apiCode = (error: unknown) => (error as { body?: { code?: string } } | null)?.body?.code;

export async function startStaffMfaAction(): Promise<MfaStartResult> {
  const { error } = await enrollingSession();
  if (error) return { ok: false, code: error };
  try {
    const result = await getAuth().api.enableTwoFactor({ headers: await headers(), body: { method: "totp" } });
    const key = result.method === "totp" ? totpKeyFromUri(result.totpURI) : null;
    if (result.method !== "totp" || !key) return { ok: false, code: "generic" };
    return { ok: true, key, uri: result.totpURI, backupCodes: result.backupCodes };
  } catch (e) {
    console.error("[staff-mfa] start failed", apiCode(e) ?? (e instanceof Error ? e.message : e));
    return { ok: false, code: "generic" };
  }
}

export async function confirmStaffMfaAction(input: unknown): Promise<MfaConfirmResult> {
  const { current, error } = await enrollingSession();
  if (error) return { ok: false, code: error };
  const code = typeof input === "string" ? cleanCode(input, "totp") : null;
  if (!code) return { ok: false, code: "MFA_CODE_INVALID" };
  try {
    await getAuth().api.verifyTOTP({ headers: await headers(), body: { code } });
  } catch (e) {
    const reason = apiCode(e);
    if (reason === "INVALID_CODE") return { ok: false, code: "MFA_CODE_INVALID" };
    if (reason === "TOTP_NOT_ENABLED") return { ok: false, code: "MFA_RESTART" };
    console.error("[staff-mfa] confirm failed", reason ?? (e instanceof Error ? e.message : e));
    return { ok: false, code: "generic" };
  }
  await completeMfaEnrolment(current.userId);
  return { ok: true };
}
