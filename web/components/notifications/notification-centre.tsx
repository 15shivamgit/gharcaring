import { Bell } from "lucide-react";
import type { Actor } from "@/lib/auth/actor";
import { activeTemplateOverrides } from "@/lib/data/message-templates";
import { listOwnNotifications } from "@/lib/data/notifications";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { groupByDay } from "@/lib/notifications/centre";
import { isNotificationType, noticePath, noticeText } from "@/lib/notifications/catalog";
import { formatTimeIST } from "@/lib/utils/dates";
import { EmptyState } from "@/components/shared/empty-state";
import { MarkAllRead } from "./mark-all-read";
import { NotificationRow } from "./notification-row";

/**
 * The notification centre (P6-T04, FR-A-08, 08 §1.3): the caller's newest 50 notifications,
 * grouped by India day, in the page's language. Used by the customer and partner apps; the page
 * checks the session first.
 */
export async function NotificationCentre({ actor, locale, t, emptyBody }: { actor: Actor; locale: Locale; t: Messages; emptyBody: string }) {
  const [rows, overrides] = await Promise.all([listOwnNotifications(actor), activeTemplateOverrides()]);
  const items = rows.flatMap((row) => (isNotificationType(row.type) ? [{ ...row, type: row.type }] : []));
  const a = t.alerts;
  const groups = groupByDay(items, { now: new Date(), locale, today: a.today, yesterday: a.yesterday });

  return (
    <div className="space-y-5">
      <div className="flex min-h-10 items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{a.title}</h1>
        {items.some((n) => n.readAt === null) ? <MarkAllRead label={a.markAllRead} /> : null}
      </div>

      {groups.length === 0 ? (
        <EmptyState icon={Bell} title={a.emptyTitle} body={emptyBody} />
      ) : (
        groups.map((group) => (
          <section key={group.day} aria-labelledby={`day-${group.day}`} className="space-y-2">
            <h2 id={`day-${group.day}`} className="text-sm font-semibold text-ink-muted">
              {group.label}
            </h2>
            <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
              {group.items.map((n) => {
                const { title, body } = noticeText(n.type, n.params, locale, t, overrides.get(n.type));
                return (
                  <li key={n.id}>
                    <NotificationRow
                      id={n.id}
                      href={noticePath(n.type, n.bookingId, locale, n.params)}
                      unread={n.readAt === null}
                      title={title}
                      body={body}
                      time={formatTimeIST(n.createdAt, locale)}
                      dateTime={n.createdAt.toISOString()}
                      unreadLabel={a.unread}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
