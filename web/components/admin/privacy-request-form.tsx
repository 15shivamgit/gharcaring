"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import { privacyRequestChannels, privacyRequestTypes, type PrivacyRequestChannel, type PrivacyRequestType } from "@/lib/db/schema/enums";
import { PRIVACY_SLA_DAYS, PRIVACY_TEXT_MAX } from "@/lib/admin/privacy";
import { fmt } from "@/lib/i18n/format";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { useRunner, type RunnerResult } from "@/components/admin/kit/use-runner";

/*
 * "Log a privacy request" on a customer's or partner's admin page (AC-T16, 09 §6.8): for a DPDP
 * request that came outside the app. Saving opens the new request.
 */

type Pr = Messages["admin"]["pr"];
const input = "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

export function PrivacyRequestForm({
  userId,
  base,
  action,
  t,
  te,
}: {
  userId: string;
  /** `/[locale]/admin/privacy` */
  base: string;
  action: (userId: string, input: { type: PrivacyRequestType; channel: PrivacyRequestChannel; details: string }) => Promise<RunnerResult & { id?: string }>;
  t: Pr;
  te: Messages["errors"];
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const { pending, error, run } = useRunner(te);
  const [type, setType] = useState<PrivacyRequestType>("export");
  const [channel, setChannel] = useState<PrivacyRequestChannel>("phone");
  const [details, setDetails] = useState("");
  const created = useRef<string | undefined>(undefined);

  return (
    <form
      className="space-y-3"
      aria-labelledby="privacy-log-title"
      data-testid="privacy-log"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          async () => {
            const result = await action(userId, { type, channel, details });
            if (result.ok) created.current = result.id;
            return result;
          },
          () => router.push(created.current ? `${base}/${created.current}` : base),
        );
      }}
    >
      <h3 id="privacy-log-title" className="flex items-center gap-2 font-semibold">
        <ShieldCheck aria-hidden="true" className="size-4" />
        {t.logTitle}
      </h3>
      <p className="text-xs text-ink-muted">{fmt(t.logIntro, { days: PRIVACY_SLA_DAYS })}</p>
      {/* Disabled until hydrated, so a choice made before React takes over isn't reset by it. */}
      <fieldset disabled={!hydrated || pending} className="min-w-0 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">
            <span>{t.type}</span>
            <select value={type} onChange={(event) => setType(event.target.value as PrivacyRequestType)} className={input}>
              {privacyRequestTypes.map((x) => (
                <option key={x} value={x}>
                  {t.types[x]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>{t.channel}</span>
            <select value={channel} onChange={(event) => setChannel(event.target.value as PrivacyRequestChannel)} className={input}>
              {privacyRequestChannels.map((x) => (
                <option key={x} value={x}>
                  {t.channels[x]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-sm font-medium">
          <span>{t.details}</span>
          <textarea
            rows={2}
            maxLength={PRIVACY_TEXT_MAX}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            className="w-full rounded-[10px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy-700 focus:outline-none"
          />
        </label>
      </fieldset>
      {error ? <FormMessage tone="error">{error}</FormMessage> : null}
      <Button type="submit" variant="outline" size="sm" disabled={pending || !hydrated} aria-busy={pending}>
        {pending ? t.logging : t.log}
      </Button>
    </form>
  );
}
