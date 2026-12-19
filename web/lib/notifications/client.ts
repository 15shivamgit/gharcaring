/*
 * The notification centre in the browser (P6-T04, 03 §5): the unread count for the Alerts badge,
 * and marking notifications read. Marking tells the badge the new count at once (a window event),
 * so it doesn't wait for its next 60 s poll.
 */

export const UNREAD_URL = "/api/notifications/unread";
export const READ_URL = "/api/notifications/read";
/** The window event that carries a fresh unread count (`detail`: number). */
export const UNREAD_EVENT = "gharcare:unread";

/** The caller's unread count; "gone" when signed out (401); null on any other trouble (try later). */
export async function fetchUnread(): Promise<number | "gone" | null> {
  try {
    const res = await fetch(UNREAD_URL, { cache: "no-store", headers: { accept: "application/json" } });
    if (!res.ok) {
      // Close the unread body: a response left open counts as still loading (Lighthouse then
      // waited its full 45 s on every signed-in page, P8-T09).
      void res.body?.cancel().catch(() => {});
      return res.status === 401 ? "gone" : null;
    }
    return unreadOf(await res.json());
  } catch {
    return null;
  }
}

/**
 * Marks the given notifications read, or all of them, and announces the new count. `keepalive`
 * lets the request finish while a tap on a notification is already opening its page. Resolves
 * to the new count, or null if it didn't work.
 */
export async function markNotificationsRead(ids?: string[]): Promise<number | null> {
  try {
    const res = await fetch(READ_URL, {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(ids ? { ids } : {}),
    });
    if (!res.ok) return null;
    const unread = unreadOf(await res.json());
    if (unread !== null) announceUnread(unread);
    return unread;
  } catch {
    return null;
  }
}

export function announceUnread(count: number): void {
  window.dispatchEvent(new CustomEvent(UNREAD_EVENT, { detail: count }));
}

function unreadOf(body: unknown): number | null {
  const unread = (body as { unread?: unknown } | null)?.unread;
  return typeof unread === "number" && Number.isFinite(unread) && unread >= 0 ? unread : null;
}
