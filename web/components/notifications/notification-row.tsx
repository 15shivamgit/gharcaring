"use client";

import { useState } from "react";
import Link from "next/link";
import { markNotificationsRead } from "@/lib/notifications/client";
import { cn } from "@/lib/utils/cn";

type Props = {
  id: string;
  href: string;
  unread: boolean;
  title: string;
  body: string;
  /** e.g. "4:30 pm" (India time) and its ISO instant. */
  time: string;
  dateTime: string;
  /** Read out for unread ones, e.g. "Unread". */
  unreadLabel: string;
};

/**
 * One notification in the centre (P6-T04): a link to its page. Unread ones are tinted and have a
 * dot; a tap marks it read (without waiting) and shows it read at once.
 */
export function NotificationRow({ id, href, unread: serverUnread, title, body, time, dateTime, unreadLabel }: Props) {
  const [tapped, setTapped] = useState(false);
  const unread = serverUnread && !tapped;

  return (
    <Link
      href={href}
      data-testid="notification"
      data-unread={unread ? "true" : undefined}
      onClick={() => {
        if (!unread) return;
        setTapped(true);
        void markNotificationsRead([id]);
      }}
      className={cn(
        "flex h-full min-h-11 gap-3 rounded-md border px-4 py-3 hover:border-navy-100",
        unread ? "border-navy-100 bg-navy-50" : "border-border bg-surface",
      )}
    >
      <span aria-hidden="true" className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", unread ? "bg-orange-500" : "bg-transparent")} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn("text-sm text-ink", unread ? "font-bold" : "font-semibold")}>{title}</span>
          <time dateTime={dateTime} className="shrink-0 text-xs text-ink-muted">
            {time}
          </time>
        </span>
        <span className="mt-0.5 block text-sm text-ink-muted">{body}</span>
        {unread ? <span className="sr-only">{unreadLabel}</span> : null}
      </span>
    </Link>
  );
}
