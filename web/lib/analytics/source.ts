/*
 * Where a visitor came from, for funnel events (P2-T15, ADR-018). Worked out once per browser
 * tab session, on the first page they land on, and kept in sessionStorage — so it survives the
 * login redirect that strips the referrer. Values are short channel names, never URLs.
 */

const KEY = "gc-src";

const REFERRERS: [RegExp, string][] = [
  [/(^|\.)google\./, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(wa\.me|whatsapp\.com)$/, "whatsapp"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "twitter"],
];

/**
 * `?utm_source=` wins (cleaned to a short slug); then the referrer's site; a launch from the
 * installed app is "pwa"; nothing at all is "direct".
 */
export function classifySource({ search, referrer, host, standalone }: { search: string; referrer: string; host: string; standalone: boolean }): string {
  const utm = new URLSearchParams(search).get("utm_source");
  const slug = utm
    ?.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "")
    .replace(/\d{5,}/g, "")
    .slice(0, 30);
  if (slug) return slug;
  let from = "";
  try {
    from = referrer ? new URL(referrer).hostname.toLowerCase() : "";
  } catch {
    from = "";
  }
  if (!from) return standalone ? "pwa" : "direct";
  if (from === host.toLowerCase()) return "internal";
  return REFERRERS.find(([re]) => re.test(from))?.[1] ?? "other";
}

/** The session's entry source; the first call (on the landing page) decides it. */
export function entrySource(): string {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return saved;
    const source = classifySource({
      search: location.search,
      referrer: document.referrer,
      host: location.hostname,
      standalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
    });
    sessionStorage.setItem(KEY, source);
    return source;
  } catch {
    return "unknown";
  }
}
