"use client";

import { useEffect, useSyncExternalStore } from "react";
import Script from "next/script";
import Link from "next/link";
import type { TrackingIds } from "@/lib/cms/site-settings";
import { consentSnapshot, parseConsent, readConsentSnapshot, saveConsent, setConsentBannerOpen, subscribeConsent, tagKinds } from "@/lib/consent/consent";
import { Button } from "@/components/ui/button";

/*
 * Tracking tags behind a cookie banner (AC-T22, 09 §7.13). Rendered only when an id is set. The
 * banner is a bar fixed to the bottom (it moves nothing) with Accept and Reject of equal weight;
 * only after Accept do GA4 / Google Ads (one gtag.js) and the Meta Pixel load, `lazyOnload`.
 * The ids passed Site settings' exact shapes, and go into the scripts as JSON strings.
 */

export type ConsentText = { label: string; text: string; accept: string; reject: string; privacy: string };

// The server renders nothing here: the banner appears after hydration, as an overlay.
const onServer = () => "server";

export function TrackingTags({ ids, privacyHref, t }: { ids: TrackingIds; privacyHref: string; t: ConsentText }) {
  const kinds = tagKinds(ids);
  const snapshot = useSyncExternalStore(subscribeConsent, consentSnapshot, onServer);
  const ready = snapshot !== "server";
  const { reopened, raw } = readConsentSnapshot(ready ? snapshot : "0");
  const choice = ready ? parseConsent(raw, kinds) : null;
  const asking = ready && kinds.length > 0 && (choice === null || reopened);

  useEffect(() => {
    setConsentBannerOpen(asking);
    return () => setConsentBannerOpen(false);
  }, [asking]);

  const gtagId = ids.ga4 || ids.googleAds;
  const configs = [ids.ga4, ids.googleAds].filter(Boolean).map((id) => `gtag('config',${JSON.stringify(id)});`);

  return (
    <>
      {choice === "granted" && gtagId ? (
        <>
          <Script id="gtag-src" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gtagId)}`} strategy="lazyOnload" />
          <Script id="gtag-init" strategy="lazyOnload">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());${configs.join("")}`}
          </Script>
        </>
      ) : null}
      {choice === "granted" && ids.metaPixel ? (
        <Script id="meta-pixel" strategy="lazyOnload">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(ids.metaPixel)});fbq('track','PageView');`}
        </Script>
      ) : null}
      {asking ? (
        <section
          aria-label={t.label}
          data-testid="consent-banner"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface p-4 shadow-[0_-4px_16px_rgb(0_0_0/0.08)]"
        >
          <div className="mx-auto flex max-w-280 flex-col gap-3 md:flex-row md:items-center md:gap-6">
            <p className="flex-1 text-sm text-ink">
              {t.text}{" "}
              <Link href={privacyHref} className="font-semibold text-navy-700 underline">
                {t.privacy}
              </Link>
            </p>
            <div className="grid grid-cols-2 gap-3 md:flex">
              <Button variant="outline" size="sm" onClick={() => saveConsent("denied", kinds)}>
                {t.reject}
              </Button>
              <Button variant="outline" size="sm" onClick={() => saveConsent("granted", kinds)}>
                {t.accept}
              </Button>
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}

