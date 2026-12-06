/*
 * The push message format (05-external-services §5): Declarative Web Push — `web_push: 8030` with
 * a `notification` that Safari 18.4+ shows by itself. Every other browser hands the same JSON to
 * our service worker, which shows it (lib/push/sw-handlers.ts). Shared by the server and the worker.
 */

export const DECLARATIVE_PUSH = 8030;

export type PushNotice = {
  title: string;
  body: string;
  /** Absolute URL on our site, opened on tap. */
  navigate: string;
  lang?: "en" | "hi";
  /** A newer notification with the same tag replaces the older one (e.g. one per booking). */
  tag?: string;
};

export type PushMessage = { web_push: typeof DECLARATIVE_PUSH; notification: PushNotice };

export function pushMessage(notice: PushNotice): PushMessage {
  return { web_push: DECLARATIVE_PUSH, notification: notice };
}

/**
 * The page `url` points at, on `origin` (the worker's own site): only its path is kept, so a
 * www / staging host mismatch still opens the right page and nothing opens another site.
 * Not an http(s) URL → the home page.
 */
export function sameOriginUrl(url: unknown, origin: string): string {
  if (typeof url === "string" && url !== "") {
    try {
      const parsed = new URL(url, origin);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return `${origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      // not a URL
    }
  }
  return `${origin}/`;
}

export const CUSTOMER_ICON = "/icons/icon-192.png";
export const PARTNER_ICON = "/icons/partner-192.png";
/** When a message can't be read, the worker must still show something (userVisibleOnly). */
export const FALLBACK_TITLE = "GharCare";

export type ShownNotice = {
  title: string;
  /** `renotify`: a notification that replaces one with the same tag still alerts. */
  options: { body: string; icon: string; lang?: string; tag?: string; renotify?: true; data: { url: string } };
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** What the service worker shows for a push's JSON: our message, or a plain "GharCare" fallback. */
export function noticeFromPush(data: unknown, origin: string): ShownNotice {
  const n = (data as { notification?: Record<string, unknown> } | null)?.notification;
  const title = text(n?.title, 120);
  const url = sameOriginUrl(n?.navigate, origin);
  const partner = /^\/(?:(?:en|hi)\/)?partner(?:\/|$)/.test(new URL(url).pathname);
  return {
    title: title || FALLBACK_TITLE,
    options: {
      body: title ? text(n?.body, 500) : "",
      icon: partner ? PARTNER_ICON : CUSTOMER_ICON,
      ...(n?.lang === "en" || n?.lang === "hi" ? { lang: n.lang } : {}),
      ...(typeof n?.tag === "string" && n.tag ? { tag: n.tag.slice(0, 64), renotify: true as const } : {}),
      data: { url },
    },
  };
}
