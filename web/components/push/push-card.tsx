"use client";

import { useId, useState } from "react";
import { BellRing, Share } from "lucide-react";
import type { PushApp } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { Button, buttonVariants } from "@/components/ui/button";
import { chromeIntentUrl } from "@/lib/push/client";
import { usePush } from "@/lib/hooks/use-push";
import { cn } from "@/lib/utils/cn";

const DISMISS_KEY = "gc-push-card-dismissed-at";
/** Long Hindi labels at large text sizes wrap instead of pushing the page sideways. */
const WRAP = "h-auto min-h-10 py-2 whitespace-normal";
const DISMISS_DAYS = 7;

function recentlyDismissed() {
  try {
    return Date.now() - Number(localStorage.getItem(DISMISS_KEY) ?? 0) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

/**
 * "Turn on notifications" (P6-T02): on the customer's home and booking detail once they have a
 * booking, and on the partner home. Permission is asked only after the tap. iPhone outside the
 * Home Screen app: the Add-to-Home-Screen hint; an Android app's browser: "Open in Chrome".
 * Hidden when on, unsupported or blocked (the profile explains those), and for 7 days after "Not now".
 */
export function PushCard({ publicKey, app, userId, appName, t }: { publicKey: string; app: PushApp; userId: string; appName: string; t: Messages["push"] }) {
  const { view, busy, problem, turnOn } = usePush({ publicKey, app, userId });
  const [dismissed, setDismissed] = useState(() => typeof window !== "undefined" && recentlyDismissed());
  const id = useId();

  const justBlocked = view === "denied" && problem === "denied";
  if (dismissed || !(view === "off" || view === "ios-install" || view === "in-app" || justBlocked)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // storage blocked: hidden until the next visit
    }
    setDismissed(true);
  };

  const title = view === "ios-install" ? t.iosTitle : view === "in-app" ? t.inAppTitle : app === "partner" ? t.partnerCardTitle : t.cardTitle;
  const body =
    view === "ios-install" ? fmt(t.iosHint, { app: appName }) : view === "in-app" ? fmt(t.inAppBody, { app: appName }) : app === "partner" ? t.partnerCardBody : t.cardBody;

  return (
    <section aria-labelledby={id} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="push-card" data-state={view}>
      <div className="flex items-start gap-3">
        {view === "ios-install" ? (
          <Share aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-navy-700" />
        ) : (
          <BellRing aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-navy-700" />
        )}
        <div className="min-w-0 space-y-1">
          <h2 id={id} className="font-semibold">
            {title}
          </h2>
          <p className="text-sm text-ink-muted">{body}</p>
        </div>
      </div>
      {problem ? (
        <p role="alert" className="text-sm font-medium text-red-600">
          {problem === "denied" ? t.denied : t.failed}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {view === "off" ? (
          <Button variant="cta" size="sm" onClick={turnOn} disabled={busy} aria-busy={busy} className={WRAP}>
            <BellRing aria-hidden="true" />
            {busy ? t.turningOn : t.turnOn}
          </Button>
        ) : null}
        {view === "in-app" ? (
          <a href={chromeIntentUrl(window.location.href)} className={cn(buttonVariants({ variant: "cta", size: "sm" }), WRAP)}>
            {t.openInChrome}
          </a>
        ) : null}
        <Button variant="ghost" size="sm" onClick={dismiss} className={WRAP}>
          {t.notNow}
        </Button>
      </div>
    </section>
  );
}
