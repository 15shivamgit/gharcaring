import { sendToSentry, type ErrorReport } from "./sentry";

/*
 * Server errors (P8-T08): Next calls instrumentation.ts `onRequestError` for an uncaught error in a
 * page, route handler, server action or the proxy. Next's own control-flow throws (redirect,
 * notFound, dynamic bail-outs) are not errors and are skipped.
 */

type RequestInfo = { path: string; method: string };
type ContextInfo = { routePath?: string; routeType?: string; renderSource?: string };

const CONTROL_FLOW = /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING|NEXT_PRERENDER_INTERRUPTED|HANGING_PROMISE_REJECTION)/;

export function requestErrorReport(error: unknown, request: RequestInfo, context: ContextInfo): ErrorReport | null {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  if (digest && CONTROL_FLOW.test(digest)) return null;
  const e = error instanceof Error ? error : new Error(String(error));
  return {
    source: "server",
    type: e.name,
    message: e.message,
    stack: e.stack,
    path: request.path,
    method: request.method,
    tags: { routePath: context.routePath, routeType: context.routeType, renderSource: context.renderSource, digest },
  };
}

export async function reportRequestError(error: unknown, request: RequestInfo, context: ContextInfo): Promise<void> {
  const report = requestErrorReport(error, request, context);
  if (report) await sendToSentry(report);
}
