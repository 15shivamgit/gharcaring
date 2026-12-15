"use client";

import { reopenConsent } from "@/lib/consent/consent";

/** Footer link "Cookie choices" (AC-T22): shows the cookie banner again. Only while a tag is set. */
export function CookieChoices({ label, className }: { label: string; className?: string }) {
  return (
    <button type="button" className={className} onClick={reopenConsent} data-testid="cookie-choices">
      {label}
    </button>
  );
}
