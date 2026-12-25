import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gift, MessageCircle, TicketPercent } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getSetting } from "@/lib/data/settings";
import { listOwnRewards } from "@/lib/data/referrals";
import { ensureReferralCode } from "@/lib/services/referrals";
import { rewardState, whatsappShareHref } from "@/lib/referrals/share";
import { siteUrl } from "@/lib/seo/site-url";
import { formatINR } from "@/lib/utils/money";
import { formatDayIST, todayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { buttonVariants } from "@/components/ui/button";
import { CopyCode } from "@/components/referrals/copy-code";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.refer.title };
}

/** Refer a friend (P9-T02, 06 §17.2, 08): the customer's code, a WhatsApp share, how it works, their rewards. */
export default async function ReferPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  if (!(await getSetting("referral_enabled"))) notFound();
  const [code, rewards, newPaise, rewardPaise, days, cap] = await Promise.all([
    ensureReferralCode(session.actor),
    listOwnRewards(session.actor),
    getSetting("referral_new_discount_paise"),
    getSetting("referral_reward_paise"),
    getSetting("referral_reward_valid_days"),
    getSetting("referral_monthly_cap"),
  ]);
  const r = t.refer;
  const friendGets = formatINR(newPaise, locale);
  const youGet = formatINR(rewardPaise, locale);
  const share = fmt(r.shareText, { code, amount: friendGets, url: `${siteUrl}/${locale}` });
  const today = todayIST();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{r.title}</h1>

      {/* From lg: your code and Share on the left; how it works and your rewards on the right. */}
      <div className="space-y-5 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6 lg:space-y-0">
        <section className="space-y-4 rounded-(--radius-lg) bg-navy-700 p-5 text-on-strong lg:row-span-2">
          <p className="flex items-start gap-3 text-base font-semibold">
            <Gift aria-hidden="true" className="mt-0.5 size-6 shrink-0" />
            {fmt(r.intro, { friend: friendGets, you: youGet })}
          </p>
          <div className="space-y-2 rounded-md bg-surface p-4 text-ink">
            <p className="text-sm text-ink-muted">{r.codeLabel}</p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-2xl font-bold tracking-widest" data-testid="referral-code">
                {code}
              </p>
              <CopyCode code={code} copy={r.copy} copied={r.copied} />
            </div>
          </div>
          <a
            href={whatsappShareHref(share)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "cta", size: "lg", block: true })}
            data-testid="referral-share"
          >
            <MessageCircle aria-hidden="true" />
            {r.share}
          </a>
        </section>

        <section aria-labelledby="refer-how" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:col-start-2">
          <h2 id="refer-how" className="font-semibold">
            {r.howTitle}
          </h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>{r.step1}</li>
            <li>{fmt(r.step2, { amount: friendGets })}</li>
            <li>{fmt(r.step3, { amount: youGet, days })}</li>
          </ol>
          <p className="text-xs text-ink-muted">{fmt(r.rules, { cap })}</p>
        </section>

        <section aria-labelledby="refer-rewards" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:col-start-2">
          <h2 id="refer-rewards" className="font-semibold">
            {r.rewardsTitle}
          </h2>
          {rewards.length === 0 ? (
            <p className="text-sm text-ink-muted" data-testid="rewards-empty">
              {r.noRewards}
            </p>
          ) : (
            <ul className="divide-y divide-border" data-testid="rewards">
              {rewards.map((w) => {
                const state = rewardState(w, today);
                return (
                  <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <TicketPercent aria-hidden="true" className="size-5 shrink-0 text-navy-700" />
                      <span>
                        <span className="block font-mono font-semibold tracking-wide">{w.code}</span>
                        <span className="text-xs text-ink-muted">
                          {fmt(r.rewardOff, { amount: formatINR(w.value, locale) })}
                          {w.validUntil ? ` · ${fmt(r.validTill, { date: formatDayIST(w.validUntil, locale) })}` : ""}
                        </span>
                      </span>
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        state === "available" ? "bg-green-50 text-green-700" : "bg-navy-50 text-ink-muted",
                      )}
                    >
                      {r.states[state]}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-ink-muted">{r.useHint}</p>
        </section>
      </div>
    </div>
  );
}
