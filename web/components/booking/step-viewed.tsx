"use client";

import { useEffect } from "react";
import { trackServiceViewed, trackStepViewed, trackWizardLeft } from "@/lib/analytics/funnel";

/** Sends `booking_step_viewed` once per visit to a wizard step (P2-T05, P2-T15). */
export function StepViewed({ step, service, city }: { step: number; service: string; city?: string }) {
  useEffect(() => {
    trackStepViewed(service, step, city);
  }, [step, service, city]);
  return null;
}

/** Sends `service_viewed` on the public service page (P2-T15). */
export function ServiceViewed({ service }: { service: string }) {
  useEffect(() => {
    trackServiceViewed(service);
  }, [service]);
  return null;
}

let mounted = 0;

/**
 * Lives in the wizard layout, so it stays mounted across steps 1–3. Leaving the wizard
 * (unmount) or closing the page without confirming sends `booking_abandoned` (best effort).
 * The unmount check waits a tick so a quick remount (React dev double effects) doesn't count.
 */
export function WizardExitTracker() {
  useEffect(() => {
    mounted += 1;
    const onHide = () => trackWizardLeft("closed");
    window.addEventListener("pagehide", onHide);
    return () => {
      mounted -= 1;
      window.removeEventListener("pagehide", onHide);
      setTimeout(() => {
        if (mounted === 0) trackWizardLeft("left");
      }, 0);
    };
  }, []);
  return null;
}
