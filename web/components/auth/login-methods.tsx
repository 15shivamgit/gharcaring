"use client";

import { useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { SignInMethods } from "@/lib/auth/methods";
import type { Locale } from "@/lib/i18n/config";
import { cn } from "@/lib/utils/cn";
import { FormMessage } from "./form-message";
import { PhoneForm } from "./phone-form";
import { EmailForm } from "./email-form";
import { GoogleButton } from "./google-button";
import type { AuthStrings } from "./auth-errors";

type Tab = "phone" | "email";

/**
 * The sign-in screen's choices (08 §1.2, ADR-038): tabs **Mobile OTP** / **Email** (Email only when
 * set up), the WhatsApp and Google buttons when set up. A Google step that came back with `?error=`
 * says so above the form.
 */
export function LoginMethods({ t, locale, methods }: { t: AuthStrings; locale: Locale; methods: SignInMethods }) {
  const [tab, setTab] = useState<Tab>("phone");
  const googleError = useSearchParams().get("error");
  const id = useId();
  const tabs = useRef<Record<Tab, HTMLButtonElement | null>>({ phone: null, email: null });
  const google = methods.google ? <GoogleButton t={t} locale={locale} /> : null;
  const list: Tab[] = methods.email ? ["phone", "email"] : ["phone"];

  const select = (next: Tab) => {
    setTab(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="space-y-4 short:space-y-3">
      <p className="text-balance text-ink-muted">{tab === "email" ? t.loginSubtitleEmail : t.loginSubtitle}</p>
      {googleError ? <FormMessage tone="error">{t.errors.googleCancelled}</FormMessage> : null}
      {list.length > 1 ? (
        <div
          role="tablist"
          aria-label={t.methodLabel}
          className="grid grid-cols-2 gap-1 rounded-md border border-border bg-surface p-1"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              select(tab === "phone" ? "email" : "phone");
            }
          }}
        >
          {list.map((key) => (
            <button
              key={key}
              ref={(el) => {
                tabs.current[key] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-${key}-tab`}
              aria-selected={tab === key}
              aria-controls={`${id}-${key}`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              className={cn(
                "h-11 rounded-sm text-sm font-semibold transition-colors short:h-10",
                tab === key ? "bg-navy-700 text-on-strong" : "text-ink hover:bg-navy-50",
              )}
            >
              {key === "phone" ? t.tabPhone : t.tabEmail}
            </button>
          ))}
        </div>
      ) : null}
      <div role={list.length > 1 ? "tabpanel" : undefined} id={`${id}-${tab}`} aria-labelledby={list.length > 1 ? `${id}-${tab}-tab` : undefined}>
        {tab === "phone" ? (
          <PhoneForm t={t} locale={locale} whatsapp={methods.whatsapp} secondary={google} />
        ) : (
          <EmailForm t={t} locale={locale} secondary={google} />
        )}
      </div>
    </div>
  );
}
