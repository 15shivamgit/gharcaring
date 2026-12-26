import type { ReactNode } from "react";
import { Phone, Search, Star } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { MechanicPublic } from "@/lib/data/mechanics";
import { fmt } from "@/lib/i18n/format";
import { formatPhoneDisplay, telHref } from "@/lib/support/links";
import { buttonVariants } from "@/components/ui/button";

/**
 * Technician card on the booking detail (P2-T07, P3-T11, FR-C-12). Before anyone is assigned it
 * is the "Finding the best technician…" placeholder. Then photo, name, rating, jobs done, skills
 * and **Call** — `phone` is only given inside the NFR-S-05 window (assigned until 24 h after
 * completion); after that the card says the number is hidden.
 */
export function MechanicCard({
  mechanic,
  phone,
  locale,
  t,
  findingLabel,
  chat,
}: {
  mechanic: MechanicPublic | null;
  /** The technician's number (E.164), or null outside the NFR-S-05 window. */
  phone: string | null;
  locale: Locale;
  t: Messages["bookings"];
  findingLabel: string;
  /** The chat button (P9-T11), while the customer may read the chat. */
  chat?: ReactNode;
}) {
  if (!mechanic) {
    const finding = (
      <p className="flex items-center gap-2 rounded-md bg-navy-50 p-3 text-sm text-navy-700" data-testid="mechanic-finding">
        <Search aria-hidden="true" className="size-4 shrink-0" />
        {findingLabel}
      </p>
    );
    // Reassigned: the earlier messages stay readable (06 §19.1).
    return chat ? (
      <div className="space-y-2">
        {finding}
        {chat}
      </div>
    ) : (
      finding
    );
  }
  const name = mechanic.fullName ?? "—";
  const skills = mechanic.skills.map((s) => (locale === "hi" ? s.nameHi : s.nameEn)).join(", ");
  return (
    <section aria-label={t.mechanicTitle} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="mechanic-card">
      <div className="flex items-center gap-3">
        {mechanic.avatarFileId ? (
          // Avatars are public files behind our own route; next/image would add nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/files/${mechanic.avatarFileId}`} alt="" className="size-12 shrink-0 rounded-full object-cover" />
        ) : (
          <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-navy-700 text-lg font-bold text-on-strong">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-muted">{t.mechanicTitle}</p>
          <p className="truncate font-semibold" data-testid="mechanic-name">
            {name}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
            {mechanic.ratingCount > 0 ? (
              <span className="inline-flex items-center gap-0.5 font-semibold text-ink">
                <Star aria-hidden="true" className="size-3.5 fill-orange-500 text-orange-500" />
                {mechanic.ratingAvg.toFixed(1)} · {mechanic.ratingCount}
              </span>
            ) : (
              <span>{t.mechanicNew}</span>
            )}
            <span>{fmt(t.mechanicJobs, { count: mechanic.jobsCompleted })}</span>
          </p>
          {skills ? <p className="truncate text-xs text-ink-muted">{skills}</p> : null}
        </div>
        {phone ? (
          <a
            href={telHref(phone)}
            aria-label={fmt(t.mechanicCallLabel, { name })}
            title={formatPhoneDisplay(phone)}
            className={buttonVariants({ variant: "success", size: "sm" })}
            data-testid="call-mechanic"
          >
            <Phone aria-hidden="true" />
            {t.mechanicCall}
          </a>
        ) : null}
      </div>
      {!phone ? <p className="text-xs text-ink-muted">{t.mechanicPhoneHidden}</p> : null}
      {chat}
    </section>
  );
}
