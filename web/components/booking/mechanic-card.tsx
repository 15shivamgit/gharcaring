import { Search, Star } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { MechanicPublic } from "@/lib/data/mechanics";
import { fmt } from "@/lib/i18n/format";

/**
 * Technician card on the booking detail. Before anyone is assigned it is the "Finding the best
 * technician…" placeholder. The call button arrives with the partner app (Phase 3).
 */
export function MechanicCard({
  mechanic,
  locale,
  t,
  findingLabel,
}: {
  mechanic: MechanicPublic | null;
  locale: Locale;
  t: Messages["bookings"];
  findingLabel: string;
}) {
  if (!mechanic) {
    return (
      <p className="flex items-center gap-2 rounded-[var(--radius-md)] bg-navy-50 p-3 text-sm text-navy-700" data-testid="mechanic-finding">
        <Search aria-hidden="true" className="size-4 shrink-0" />
        {findingLabel}
      </p>
    );
  }
  const name = mechanic.fullName ?? "—";
  const skills = mechanic.skills.map((s) => (locale === "hi" ? s.nameHi : s.nameEn)).join(", ");
  return (
    <section aria-label={t.mechanicTitle} className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4" data-testid="mechanic-card">
      {mechanic.avatarFileId ? (
        // Avatars are public files behind our own route; next/image would add nothing here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/files/${mechanic.avatarFileId}`} alt="" className="size-12 shrink-0 rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-navy-700 text-lg font-bold text-white">
          {name.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs text-ink-muted">{t.mechanicTitle}</p>
        <p className="font-semibold">{name}</p>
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
    </section>
  );
}
