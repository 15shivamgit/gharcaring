import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getIntegrationsHealth } from "@/lib/data/admin-health";
import type { HealthState } from "@/lib/admin/health";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import type { Messages } from "@/lib/i18n/messages";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.he.title} · ${t.admin.title}` };
}

type He = Messages["admin"]["he"];

const TONE: Record<HealthState, string> = {
  green: "bg-green-50 text-green-700",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-50 text-red-600",
  off: "bg-navy-50 text-ink-muted",
};
const ICON = { green: CircleCheck, amber: TriangleAlert, red: CircleAlert, off: CircleMinus } as const;

function StateChip({ state, h }: { state: HealthState; h: He }) {
  const Icon = ICON[state];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", TONE[state])} data-state={state}>
      <Icon aria-hidden="true" className="size-3.5" />
      {h.states[state]}
    </span>
  );
}

function ago(at: Date | null, now: Date, h: He): string {
  if (!at) return h.never;
  const min = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (min < 1) return h.agoNow;
  if (min < 60) return fmt(h.agoMin, { n: min });
  if (min < 48 * 60) return fmt(h.agoHour, { n: Math.floor(min / 60) });
  return fmt(h.agoDay, { n: Math.floor(min / (24 * 60)) });
}

function every(minutes: number, h: He): string {
  if (minutes === 1) return h.everyMinute;
  if (minutes >= 7 * 24 * 60) return h.everyWeek;
  if (minutes >= 24 * 60) return h.everyDay;
  return fmt(h.everyMinutes, { n: minutes });
}

function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

function Line({ title, state, reason, children, testId, h }: { title: string; state: HealthState; reason: string; children?: ReactNode; testId: string; h: He }) {
  return (
    <li className="flex items-start justify-between gap-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid={testId} data-state={state}>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm">{reason}</p>
        {children ? <div className="text-sm text-ink-muted">{children}</div> : null}
      </div>
      <StateChip state={state} h={h} />
    </li>
  );
}

/**
 * Integrations health (AC-T16, 09 §6.8): cron jobs, status SMS, Razorpay, database size and maps,
 * each green / amber / red (or off), read when the page opens. Keys are never shown.
 */
export default async function AdminHealthPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("settings.edit", locale);
  const now = new Date();
  const health = await getIntegrationsHealth(session.actor, { now });
  const h = t.admin.he;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{h.title}</h1>
        <p className="text-sm text-ink-muted">{h.intro}</p>
        <p className={cn("mt-2 inline-flex rounded-md px-3 py-1 text-sm font-semibold", health.red > 0 ? TONE.red : TONE.green)} data-testid="health-summary">
          {health.red > 0 ? fmt(h.summaryRed, { n: health.red }) : h.summaryOk}
        </p>
      </div>

      <section aria-labelledby="cron-title" className="space-y-3">
        <h2 id="cron-title" className="text-lg font-semibold">
          {h.cronTitle}
        </h2>
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full text-sm" data-testid="health-cron">
            <caption className="sr-only">{h.cronTitle}</caption>
            <thead>
              <tr className="border-b border-border text-left text-ink-muted">
                <th scope="col" className="px-3 py-2 font-medium">
                  {h.colJob}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">
                  {h.colEvery}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {h.colLast}
                </th>
                <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">
                  {h.colTook}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {h.colState}
                </th>
              </tr>
            </thead>
            <tbody>
              {health.cron.map((c) => (
                <tr key={c.job} className="border-b border-border last:border-0 align-top" data-job={c.job} data-state={c.state}>
                  <th scope="row" className="px-3 py-2 text-left font-mono text-xs font-normal">
                    {c.job}
                    {/* Phones: the interval under the name; the Runs every / Took columns are hidden. */}
                    <span className="mt-1 block font-sans text-ink-muted sm:hidden">
                      {h.colEvery}: {every(c.everyMinutes, h)}
                    </span>
                  </th>
                  <td className="hidden px-3 py-2 whitespace-nowrap sm:table-cell">{every(c.everyMinutes, h)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{ago(c.run?.lastStartedAt ?? null, now, h)}</td>
                  <td className="hidden px-3 py-2 whitespace-nowrap tabular-nums sm:table-cell">
                    {c.run?.lastDurationMs != null ? fmt(h.tookMs, { s: (c.run.lastDurationMs / 1000).toFixed(1) }) : h.tookNone}
                  </td>
                  <td className="min-w-36 space-y-1 px-3 py-2">
                    <StateChip state={c.state} h={h} />
                    <p className="text-xs text-ink-muted">{fmt(h.cronReasons[c.reason], { code: c.run?.lastError ?? "" })}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Line title={h.smsTitle} state={health.sms.state} reason={h.smsReasons[health.sms.reason]} testId="health-sms" h={h}>
          <p>{fmt(h.smsLast, { when: ago(health.sms.lastSentAt, now, h) })}</p>
          <p>{fmt(h.smsFailed, { n: health.sms.failed24h })}</p>
        </Line>
        <Line title={h.razorpayTitle} state={health.razorpay.state} reason={h.razorpayReasons[health.razorpay.reason]} testId="health-razorpay" h={h}>
          {health.razorpay.mode ? <p>{health.razorpay.mode === "live" ? h.modeLive : h.modeTest}</p> : null}
          {health.razorpay.mode ? <p>{fmt(h.razorpayLast, { when: ago(health.razorpay.lastWebhookAt, now, h) })}</p> : null}
        </Line>
        <Line title={h.dbTitle} state={health.database.state} reason={fmt(h.dbUse, { used: size(health.database.bytes), percent: health.database.percent })} testId="health-db" h={h} />
        <Line title={h.mapsTitle} state={health.maps.state} reason={h.mapsReasons[health.maps.reason]} testId="health-maps" h={h}>
          <p>{fmt(h.mapsErrors, { n: health.maps.errorsToday })}</p>
        </Line>
        <Line title={h.diskTitle} state="off" reason={h.diskNote} testId="health-disk" h={h} />
      </ul>
    </div>
  );
}
