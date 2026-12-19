"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/monitoring/client";

/** Sends uncaught browser errors and unhandled rejections to /api/client-errors (P8-T08). Renders nothing. */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => void reportClientError(event.error ?? event.message, "error");
    const onRejection = (event: PromiseRejectionEvent) => void reportClientError(event.reason, "rejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
