import type { SmsVars } from "./templates";

/*
 * One DLT template SMS through MSG91's Flow API (P6-T10, 05 §3.1):
 *   POST https://control.msg91.com/api/v5/flow   header `authkey`
 *   { template_id, short_url: "0", recipients: [{ mobiles: "91XXXXXXXXXX", <variables> }] }
 * Success is a 2xx answer with `type: "success"`; its `message` is MSG91's request id. Never
 * throws; never logs the variables (they hold the start code).
 */

export const MSG91_FLOW_URL = "https://control.msg91.com/api/v5/flow";
export const SMS_TIMEOUT_MS = 10_000;

export type SmsResult = { ok: true; ref: string | null } | { ok: false; error: string };

export async function sendTemplate(
  authKey: string,
  templateId: string,
  mobile: string,
  vars: SmsVars,
  { fetchImpl = fetch }: { fetchImpl?: typeof fetch } = {},
): Promise<SmsResult> {
  let response: Response;
  try {
    response = await fetchImpl(MSG91_FLOW_URL, {
      method: "POST",
      headers: { authkey: authKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ template_id: templateId, short_url: "0", recipients: [{ ...vars, mobiles: mobile }] }),
      signal: AbortSignal.timeout(SMS_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    // AbortSignal.timeout rejects with a DOMException named TimeoutError (not an Error everywhere).
    return { ok: false, error: (error as { name?: unknown } | null)?.name === "TimeoutError" ? "timeout" : "network" };
  }
  const body = (await response.json().catch(() => null)) as { type?: unknown; message?: unknown } | null;
  if (response.ok && body?.type === "success") {
    const ref = typeof body.message === "string" ? body.message.slice(0, 64) : null;
    return { ok: true, ref };
  }
  return { ok: false, error: `http_${response.status}${body?.type === "error" ? "_error" : ""}` };
}
