import type { Instrumentation } from "next";

/**
 * Server error reporting (P8-T08): every uncaught server error goes to Sentry through
 * lib/monitoring (no SDK; nothing happens without SENTRY_DSN). Personal data is masked first.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("./lib/monitoring/server");
  await reportRequestError(error, request, context);
};
