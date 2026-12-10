"use client";

import { Loader2, Send, UserPlus } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import type { QueuePick } from "@/lib/bookings/dispatch-queue";
import { adminAssignAction, adminOfferAction } from "@/lib/actions/admin-bookings";
import { useRunner } from "@/components/admin/kit/use-runner";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { fmt } from "@/lib/i18n/format";
import { formatDistance } from "@/lib/utils/geo";
import { cn } from "@/lib/utils/cn";
import { formatDateTimeIST } from "@/lib/utils/dates";

/**
 * "Offer to…" on an unassigned card (AC-T04, 09 §6.1): the nearest eligible technicians with
 * Offer (a normal job offer) and Assign (straight away). Success refreshes the page (the actions
 * call refresh()), which moves the card to its new column.
 */
export function DispatchPick({
  bookingId,
  code,
  picks,
  locale,
  t,
  te,
}: {
  bookingId: string;
  code: string;
  picks: readonly QueuePick[];
  locale: Locale;
  t: Messages["admin"]["dq"];
  te: Messages["errors"];
}) {
  const { pending, error, run } = useRunner(te);

  if (!picks.length) return <p className="text-sm text-ink-muted">{t.noPicks}</p>;

  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border" aria-busy={pending}>
        {picks.map((m) => {
          const name = m.name ?? "—";
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2" data-testid="dispatch-pick">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{name}</p>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <span aria-hidden="true" className={cn("size-2 rounded-full", m.online ? "bg-green-700" : "bg-border")} />
                    {m.online ? t.online : t.offline}
                  </span>
                  <span>{m.distanceM === null ? t.noDistance : fmt(t.away, { distance: formatDistance(m.distanceM, locale) })}</span>
                  {m.inHouse ? <span>{t.inHouse}</span> : null}
                  {m.pausedUntil ? (
                    <span className="font-semibold text-amber-800" data-testid="pick-paused">
                      {fmt(t.pausedUntil, { time: formatDateTimeIST(m.pausedUntil, locale) })}
                    </span>
                  ) : null}
                </p>
              </div>
              {m.canOffer ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  aria-label={fmt(t.offerAria, { code, name })}
                  onClick={() => run(() => adminOfferAction(bookingId, m.id), () => undefined)}
                >
                  {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
                  {t.offer}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={pending}
                aria-label={fmt(t.assignAria, { code, name })}
                onClick={() => run(() => adminAssignAction(bookingId, m.id, ""), () => undefined)}
              >
                {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <UserPlus aria-hidden="true" />}
                {t.assign}
              </Button>
            </li>
          );
        })}
      </ul>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
    </div>
  );
}
