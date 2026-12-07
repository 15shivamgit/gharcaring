"use client";

import { useState, useTransition } from "react";
import { Eye } from "lucide-react";
import type { RevealResult } from "@/lib/actions/admin-pii";
import type { DeniedResult } from "@/lib/auth/admin-action";

/*
 * A masked phone number with "Show" (09 §2, AC-T02). The server checks the record's permission
 * and city, logs `pii.reveal` and returns the number, which then becomes a call link. Sits above
 * a DataTable's row link (relative z-10).
 */

export function PiiReveal({
  masked,
  target,
  action,
  labels,
}: {
  masked: string;
  /** What the action reveals for, e.g. the booking id. */
  target: string;
  action: (target: string) => Promise<RevealResult | DeniedResult>;
  labels: { showNumber: string; showFailed: string };
}) {
  const [value, setValue] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  if (value) {
    return (
      <a href={`tel:${value}`} className="relative z-10 text-xs font-semibold text-navy-700 tabular-nums hover:underline">
        {value}
      </a>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <span className="text-ink-muted tabular-nums">{masked}</span>
      <button
        type="button"
        aria-label={`${labels.showNumber}: ${masked}`}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              const result = await action(target);
              if (result.ok) setValue(result.value);
              else setFailed(true);
            } catch {
              setFailed(true);
            }
          })
        }
        className="relative z-10 inline-flex items-center gap-1 rounded-md px-1 py-0.5 font-semibold text-navy-700 hover:bg-navy-50 disabled:opacity-50"
      >
        <Eye aria-hidden="true" className="size-3.5" />
        {labels.showNumber}
      </button>
      {failed ? (
        <span role="alert" className="text-red-600">
          {labels.showFailed}
        </span>
      ) : null}
    </span>
  );
}
