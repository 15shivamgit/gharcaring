"use client";

import { CalendarPlus } from "lucide-react";
import { updateDraft } from "@/lib/booking/draft";
import { ButtonLink } from "@/components/shared/button-link";

/**
 * "Book a visit" on a usable plan's receipt (P9-T09, 06 §18.3): opens the service's booking wizard
 * with the plan's home already picked, where "Use my plan — no visit fee" is on.
 */
export function BookPlanVisit({ href, service, addressId, label }: { href: string; service: string; addressId: string; label: string }) {
  return (
    <ButtonLink href={href} variant="cta" block onClick={() => updateDraft(service, { addressId })} data-testid="plan-book-visit">
      <CalendarPlus aria-hidden="true" />
      {label}
    </ButtonLink>
  );
}
