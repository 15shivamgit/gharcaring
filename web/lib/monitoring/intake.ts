import { sendToSentry, type ErrorReport } from "./sentry";
import type { ClientErrorKind } from "./client";

/*
 * /api/client-errors (P8-T08): checks a browser report and forwards it. Only our own pages may
 * send (Sec-Fetch-Site same-origin, or an Origin equal to the host); the body is small JSON with
 * known fields. 204 when taken (or dropped on purpose), 4xx when refused.
 */

const KINDS: readonly ClientErrorKind[] = ["error", "rejection", "boundary"];
const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);

export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export function parseClientReport(text: string): ErrorReport | null {
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    body = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = KINDS.find((k) => k === body.kind);
  const type = str(body.type, 100);
  const message = str(body.message, 500);
  const path = str(body.path, 300);
  const stack = body.stack === undefined ? undefined : str(body.stack, 4000);
  if (!kind || type === null || message === null || !path?.startsWith("/") || stack === null) return null;
  return { source: "browser", type, message, ...(stack ? { stack } : {}), path, tags: { kind } };
}

type Deps = { readText: (request: Request) => Promise<string | null>; allow: () => boolean; send?: typeof sendToSentry };

export async function clientErrorIntake(request: Request, deps: Deps): Promise<number> {
  if (!sameOrigin(request)) return 403;
  const text = await deps.readText(request);
  if (text === null) return 413;
  const report = parseClientReport(text);
  if (!report) return 400;
  if (!deps.allow()) return 429;
  const ua = request.headers.get("user-agent");
  await (deps.send ?? sendToSentry)({ ...report, tags: { ...report.tags, browser: ua?.slice(0, 200) ?? undefined } });
  return 204;
}
