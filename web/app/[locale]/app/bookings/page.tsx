import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardList, History } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { listOwnBookings, type BookingTab } from "@/lib/data/bookings";
import { EmptyState } from "@/components/shared/empty-state";
import { ButtonLink } from "@/components/shared/button-link";
import { BookingCard } from "@/components/booking/booking-card";
import { RememberBookings } from "@/components/offline/remember-bookings";
import { snapshotOf } from "@/lib/offline/bookings";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.app.bookingsTitle };
}

/**
 * My bookings (P2-T07, FR-C-11): Active / Past tabs as links (`?tab=past`), 20 per page, newest
 * first; "Older bookings" follows the cursor (`?cursor=<last id>`). Works without JavaScript.
 * The bookings shown are kept on the phone for the offline page (P6-T08); the Active tab's only
 * page is all the active ones.
 */
export default async function BookingsPage({ searchParams }: PageProps<"/[locale]/app/bookings">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const tab: BookingTab = query.tab === "past" ? "past" : "active";
  const cursor = typeof query.cursor === "string" ? query.cursor : null;
  const { items, nextCursor } = await listOwnBookings(session.actor, { tab, cursor });

  const base = `/${locale}/app/bookings`;
  const tabHref = (which: BookingTab) => (which === "past" ? `${base}?tab=past` : base);
  const tb = t.bookings;

  return (
    <div className="space-y-4">
      <RememberBookings owner={session.actor.userId} bookings={items.map((b) => snapshotOf(b))} complete={tab === "active" && !cursor && !nextCursor} />
      <h1 className="text-2xl font-bold">{t.app.bookingsTitle}</h1>

      <nav aria-label={tb.tabsLabel} className="grid grid-cols-2 gap-1 rounded-full bg-navy-50 p-1 sm:max-w-sm">
        {(["active", "past"] as const).map((which) => (
          <Link
            key={which}
            href={tabHref(which)}
            aria-current={tab === which ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center justify-center rounded-full text-sm font-semibold",
              tab === which ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
            )}
          >
            {which === "past" ? tb.tabPast : tb.tabActive}
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (
        cursor ? null : (
          <EmptyState
            icon={tab === "past" ? History : ClipboardList}
            title={tab === "past" ? tb.emptyPastTitle : tb.emptyActiveTitle}
            body={tab === "past" ? tb.emptyPastBody : tb.emptyActiveBody}
            action={
              tab === "active" ? (
                <ButtonLink href={`/${locale}/app`} variant="cta">
                  {tb.bookCta}
                </ButtonLink>
              ) : undefined
            }
          />
        )
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" data-testid="booking-list">
          {items.map((b) => (
            <li key={b.id}>
              <BookingCard booking={b} href={`${base}/${b.id}`} locale={locale} t={t} />
            </li>
          ))}
        </ul>
      )}

      {cursor || nextCursor ? (
        <div className="flex items-center justify-between gap-3 text-sm font-semibold">
          {cursor ? (
            <Link href={tabHref(tab)} className="text-navy-700 hover:underline">
              ← {tb.latest}
            </Link>
          ) : (
            <span />
          )}
          {nextCursor ? (
            <Link
              href={`${tabHref(tab)}${tab === "past" ? "&" : "?"}cursor=${nextCursor}`}
              className="text-navy-700 hover:underline"
            >
              {tb.older} →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
