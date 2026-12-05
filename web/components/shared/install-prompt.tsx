"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoMark, PartnerLogoMark } from "@/components/shared/logo";
import { track } from "@/lib/analytics/track";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "gc-install-dismissed-at";
const DISMISS_DAYS = 14;

export type InstallPromptText = {
  title: string;
  body: string;
  button: string;
  dismiss: string;
  iosHint: string;
};

function recentlyDismissed() {
  const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
  return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * Android/desktop Chrome: uses `beforeinstallprompt`.
 * iOS Safari: shows the "Share → Add to Home Screen" hint (no install API there).
 * `partner` = the "GharCare Partner" install (P3-T12): partner mark; the partner layouts link
 * the partner manifest, so the browser offers that app.
 */
export function InstallPrompt({ text, partner = false }: { text: InstallPromptText; partner?: boolean }) {
  const Mark = partner ? PartnerLogoMark : LogoMark;
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);

  // Installed from the browser menu or our prompt: counted once (ADR-018).
  useEffect(() => {
    const onInstalled = () => track("app_installed");
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, []);

  const visible = Boolean(deferred) || showIosHint;
  useEffect(() => {
    if (visible) track("install_prompt_shown", { source: showIosHint ? "ios_hint" : "android" });
  }, [visible, showIosHint]);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    const ua = navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
    let timer: number | undefined;
    if (isIos) timer = window.setTimeout(() => setShowIosHint(true), 4000);

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setDeferred(null);
    setShowIosHint(false);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
  };

  if (!deferred && !showIosHint) return null;

  return (
    <div
      role="dialog"
      aria-labelledby="install-title"
      data-testid="install-prompt"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-md items-start gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4 shadow-[var(--shadow-sheet)] md:bottom-5"
    >
      <Mark className="size-11 shrink-0" />
      <div className="min-w-0 flex-1">
        <p id="install-title" className="font-semibold">
          {text.title}
        </p>
        <p className="text-sm text-ink-muted">
          {showIosHint ? (
            <>
              <Share aria-hidden="true" className="mr-1 inline size-4 align-text-bottom" />
              {text.iosHint}
            </>
          ) : (
            text.body
          )}
        </p>
        {deferred ? (
          <div className="mt-3 flex gap-2">
            <Button variant="cta" size="sm" onClick={install}>
              <Download aria-hidden="true" />
              {text.button}
            </Button>
            <Button variant="ghost" size="sm" onClick={dismiss}>
              {text.dismiss}
            </Button>
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label={text.dismiss}
        className="-m-1 grid size-10 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-navy-50"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}
