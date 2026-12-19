"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { CITIES } from "@/lib/catalog/cities";
import type { LeadSource } from "@/lib/db/schema/enums";
import { CONTACT_MESSAGE_MAX, SHORT_MESSAGE_MAX, type LeadForm as LeadFormKind } from "@/lib/leads/constants";
import { submitLeadAction } from "@/lib/actions/leads";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { cn } from "@/lib/utils/cn";

/*
 * The public lead forms (AC-T23, 09 §6.7b): contact (or bulk / AMC), call back, partner enquiry,
 * and "Notify me" from the PIN check (P4-T05: no message box; the PIN goes with it).
 * The fields are fixed in code; the server checks everything again. A hidden "website" field
 * catches bots. The phone number goes only in the Server Action's body, never in a URL.
 */

type Props = {
  form: LeadFormKind;
  source: Extract<LeadSource, "contact_page" | "service_page" | "booking_help" | "partner_page" | "area_check">;
  /** The service's slug, for a call-back. */
  service?: string;
  /** The PIN checked, for "Notify me" (`form="area"`). */
  pincode?: string;
  locale: Locale;
  t: Messages["leads"];
};

type Problem = "name" | "phone" | "email" | "city" | "message" | "RATE_LIMITED" | "UNAVAILABLE" | "network" | "generic";
const FIELD_PROBLEMS: readonly Problem[] = ["name", "phone", "email", "city", "message"];

const input =
  "h-12 w-full rounded-[10px] border border-border bg-surface px-3 text-base text-ink focus:border-navy-700 focus:outline-none aria-invalid:border-red-600";

export function LeadForm({ form, source, service, pincode, locale, t }: Props) {
  const id = useId();
  const [topic, setTopic] = useState<"general" | "bulk">("general");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState<string>(CITIES.find((c) => c.pilot)!.key);
  const [message, setMessage] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  const isContact = form === "contact";
  const isArea = form === "area";
  const maxMessage = isContact ? CONTACT_MESSAGE_MAX : SHORT_MESSAGE_MAX;
  const messageLabel = isContact ? t.messageContact : form === "callback" ? t.messageCallback : t.messagePartner;
  const submitLabel = isContact ? t.submitContact : form === "callback" ? t.submitCallback : isArea ? t.submitArea : t.submitPartner;
  const errorText: Record<Problem, string> = {
    name: t.errName,
    phone: t.errPhone,
    email: t.errEmail,
    city: t.errCity,
    message: isContact ? t.errMessageContact : t.errMessageShort,
    RATE_LIMITED: t.errRateLimited,
    UNAVAILABLE: t.errUnavailable,
    network: t.errNetwork,
    generic: t.errUnavailable,
  };
  const bad = (field: Problem) => problem === field || undefined;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setProblem(null);
    const params = new URLSearchParams(window.location.search);
    const website = (event.currentTarget.elements.namedItem("website") as HTMLInputElement).value;
    startTransition(async () => {
      try {
        const result = await submitLeadAction({
          form,
          source,
          topic,
          name,
          phone,
          email: isContact ? email : undefined,
          city,
          message,
          service,
          pincode,
          marketing,
          website,
          utm: { utm_source: params.get("utm_source"), utm_medium: params.get("utm_medium"), utm_campaign: params.get("utm_campaign") },
        });
        if (result.ok) {
          setSentTo(phone.trim());
          return;
        }
        if (result.code === "VALIDATION") setProblem(FIELD_PROBLEMS.includes(result.field as Problem) ? (result.field as Problem) : "generic");
        else setProblem(result.code);
      } catch {
        setProblem(navigator.onLine ? "UNAVAILABLE" : "network");
      } finally {
        sending.current = false;
      }
    });
  }

  if (sentTo !== null) {
    return (
      <div role="status" className="space-y-3 rounded-(--radius-lg) border border-green-700 bg-green-50 p-4" data-testid="lead-sent">
        <p className="font-semibold text-green-700">{t.thanksTitle}</p>
        <p className="text-sm text-ink">{fmt(isArea ? t.thanksArea : t.thanksBody, { phone: sentTo })}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setSentTo(null);
            setMessage("");
          }}
        >
          {t.another}
        </Button>
      </div>
    );
  }

  const fieldError = problem && FIELD_PROBLEMS.includes(problem) ? problem : null;
  return (
    <form noValidate onSubmit={submit} className="space-y-4" aria-label={submitLabel} data-testid={`lead-form-${form}`}>
      {isContact ? (
        <label className="block space-y-1 text-sm font-semibold text-ink">
          <span>{t.topic}</span>
          <select value={topic} onChange={(e) => setTopic(e.target.value === "bulk" ? "bulk" : "general")} className={input}>
            <option value="general">{t.topicGeneral}</option>
            <option value="bulk">{t.topicBulk}</option>
          </select>
        </label>
      ) : null}
      <label className="block space-y-1 text-sm font-semibold text-ink">
        <span>{t.name}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" className={input} aria-invalid={bad("name")} />
      </label>
      <div className="space-y-1">
        <label htmlFor={`${id}-phone`} className="block text-sm font-semibold text-ink">
          {t.phone}
        </label>
        {/* No `name`: the number must never end up in a URL, even if the form is ever submitted natively. */}
        <input
          id={`${id}-phone`}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          maxLength={14}
          value={phone}
          onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
          aria-invalid={bad("phone")}
          aria-describedby={`${id}-phone-help`}
          className={cn(input, "tabular-nums")}
        />
        <p id={`${id}-phone-help`} className="text-sm text-ink-muted">
          {t.phoneHelp}
        </p>
      </div>
      {isContact ? (
        <label className="block space-y-1 text-sm font-semibold text-ink">
          <span>{t.email}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} autoComplete="email" className={input} aria-invalid={bad("email")} />
        </label>
      ) : null}
      <label className="block space-y-1 text-sm font-semibold text-ink">
        <span>{t.city}</span>
        <select value={city} onChange={(e) => setCity(e.target.value)} className={input} aria-invalid={bad("city")}>
          {CITIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c[locale]}
            </option>
          ))}
          <option value="other">{t.cityOther}</option>
        </select>
      </label>
      {isArea ? null : (
        <label className="block space-y-1 text-sm font-semibold text-ink">
          <span>{messageLabel}</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={maxMessage}
            rows={isContact ? 5 : 3}
            className={cn(input, "h-auto py-2")}
            aria-invalid={bad("message")}
          />
        </label>
      )}
      {/* Honeypot: hidden from people and screen readers; bots fill every field. */}
      <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
        <label>
          {t.honeypot}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <label className="flex min-h-11 items-start gap-3 text-sm text-ink">
        <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-navy-700" />
        <span>{t.marketing}</span>
      </label>
      {problem ? <FormMessage tone="error">{errorText[fieldError ?? problem]}</FormMessage> : null}
      <Button type="submit" variant="cta" block disabled={pending} aria-busy={pending}>
        {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
        {pending ? t.sending : submitLabel}
      </Button>
    </form>
  );
}
