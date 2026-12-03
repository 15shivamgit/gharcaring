"use client";

import { useEffect } from "react";
import { track } from "@/lib/analytics/track";

/** Sends `booking_step_viewed` once per visit to a wizard step (P2-T05, ADR-018). */
export function StepViewed({ step, service }: { step: number; service: string }) {
  useEffect(() => {
    track("booking_step_viewed", { step, service });
  }, [step, service]);
  return null;
}
