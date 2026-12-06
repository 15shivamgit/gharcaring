"use client";

import { useId, useState } from "react";
import { BellRing } from "lucide-react";
import type { PushApp } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import type { TestPushResult } from "@/lib/services/push";
import { fmt } from "@/lib/i18n/format";
import { Button, buttonVariants } from "@/components/ui/button";
import { chromeIntentUrl } from "@/lib/push/client";
import { usePush } from "@/lib/hooks/use-push";
import { cn } from "@/lib/utils/cn";

/** Long Hindi labels at large text sizes wrap instead of pushing the page sideways. */
const WRAP = "h-auto min-h-10 py-2 whitespace-normal";

const TEST_TEXT: Record<TestPushResult, keyof Messages["push"]> = {
  sent: "testSent",
  too_soon: "testTooSoon",
  gone: "testGone",
  failed: "testFailed",
  unavailable: "testFailed",
};

/**
 * The profile's "Notifications" section (P6-T02, 08-screens): a switch for this phone (off
 * deletes the subscription), a test notification while on, or why it isn't possible here. The
 * admin dashboard uses it too, with an `intro` saying what it alerts about (09 §4).
 */
export function PushSettings({
  publicKey,
  app,
  userId,
  appName,
  t,
  intro,
}: {
  publicKey: string;
  app: PushApp;
  userId: string;
  appName: string;
  t: Messages["push"];
  intro?: string;
}) {
  const { view, busy, problem, turnOn, turnOff, sendTest } = usePush({ publicKey, app, userId });
  const [test, setTest] = useState<"sending" | TestPushResult | null>(null);
  const id = useId();
  const on = view === "on";

  const runTest = async () => {
    setTest("sending");
    setTest(await sendTest());
  };

  const note =
    view === "denied"
      ? t.denied
      : view === "unsupported"
        ? t.unsupported
        : view === "ios-install"
          ? fmt(t.iosHint, { app: appName })
          : view === "in-app"
            ? fmt(t.inAppBody, { app: appName })
            : null;

  return (
    <section aria-labelledby={id} className="space-y-2" data-testid="push-settings" data-state={view}>
      <h2 id={id} className="text-lg font-bold text-ink">
        {t.settingsTitle}
      </h2>
      {intro ? <p className="text-sm text-ink-muted">{intro}</p> : null}
      <div className="min-h-16 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
        {view === "on" || view === "off" ? (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-busy={busy}
            disabled={busy}
            onClick={() => {
              setTest(null);
              void (on ? turnOff() : turnOn());
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-navy-700 disabled:opacity-60"
            data-testid="push-switch"
          >
            <BellRing aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">{t.switchLabel}</span>
              <span className="block text-sm text-ink-muted">{on ? t.onHelp : t.offHelp}</span>
            </span>
            <span aria-hidden="true" className={cn("relative h-8 w-14 shrink-0 rounded-full transition-colors", on ? "bg-green-700" : "bg-navy-100")}>
              <span className={cn("absolute top-1 size-6 rounded-full bg-white shadow-(--shadow-card) transition-transform", on ? "translate-x-7" : "translate-x-1")} />
            </span>
          </button>
        ) : null}
        {note ? <p className="text-sm text-ink-muted">{note}</p> : null}
        {view === "in-app" ? (
          <a href={chromeIntentUrl(window.location.href)} className={cn(buttonVariants({ variant: "cta", size: "sm" }), WRAP)}>
            {t.openInChrome}
          </a>
        ) : null}
        {problem === "failed" ? (
          <p role="alert" className="text-sm font-medium text-red-600">
            {t.failed}
          </p>
        ) : null}
        {on ? (
          <div className="space-y-2">
            <Button variant="outline" size="sm" onClick={runTest} disabled={test === "sending"} aria-busy={test === "sending"} className={WRAP} data-testid="push-test">
              {test === "sending" ? t.testSending : t.test}
            </Button>
            {test && test !== "sending" ? (
              <p role="status" className={cn("text-sm", test === "sent" ? "text-green-700" : "text-ink-muted")} data-testid="push-test-result">
                {t[TEST_TEXT[test]]}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
