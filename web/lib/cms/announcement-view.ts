/*
 * What the announcement bar's client part needs (AC-T22), apart from lib/cms/announcement.ts:
 * that module holds the zod schema, which must not ship to the browser (P8-T06, guides/04).
 */

/** Seconds per line while the bar rotates. */
export const ANNOUNCE_INTERVAL_MS = 6_000;

export type AnnouncementLineView = { key: string; text: string; href: string | null; external: boolean };
