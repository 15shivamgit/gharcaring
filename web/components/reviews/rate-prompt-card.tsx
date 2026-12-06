"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { buttonVariants, Button } from "@/components/ui/button";

const KEY = "gc-rate-prompt-dismissed:";

const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

function wasDismissed(bookingId: string): boolean {
  try {
    return localStorage.getItem(KEY + bookingId) !== null;
  } catch {
    return false; // storage blocked: just show it
  }
}

/**
 * "How was your visit?" on the customer home (P6-T07, 08 §1.3): the latest visit completed in the
 * last 7 days without a rating. **Not now** hides it for that booking on this phone. The server
 * renders it; a phone that dismissed it hides it right after loading.
 */
export function RatePromptCard({
  bookingId,
  title,
  body,
  rateHref,
  rateLabel,
  notNowLabel,
}: {
  bookingId: string;
  title: string;
  body: string;
  rateHref: string;
  rateLabel: string;
  notNowLabel: string;
}) {
  const stored = useSyncExternalStore(subscribe, () => wasDismissed(bookingId), () => false);
  const [dismissed, setDismissed] = useState(false);
  if (stored || dismissed) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(KEY + bookingId, String(Date.now()));
    } catch {
      // storage blocked: hidden until the next visit
    }
    setDismissed(true);
  };

  return (
    <section aria-labelledby="rate-prompt-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-orange-50 p-4" data-testid="rate-prompt">
      <div className="flex items-start gap-3">
        <Star aria-hidden="true" className="mt-0.5 size-6 shrink-0 fill-orange-500 text-orange-500" />
        <div className="space-y-1">
          <h2 id="rate-prompt-title" className="font-semibold">
            {title}
          </h2>
          <p className="text-sm text-ink-muted">{body}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={rateHref} className={buttonVariants({ variant: "cta", size: "sm" })}>
          {rateLabel}
        </Link>
        <Button variant="ghost" size="sm" onClick={dismiss}>
          {notNowLabel}
        </Button>
      </div>
    </section>
  );
}
