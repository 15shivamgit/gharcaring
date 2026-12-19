import { CITIES } from "@/lib/catalog/cities";
import type { MenuContent, MenuItem } from "@/lib/cms/menus";

/*
 * Redirect manager rules (AC-T21, 09 §7.11), pure so the proxy, the service and the tests share
 * them. A path has no locale: `/services/ac-repair` covers /en/… and /hi/….
 */

export const REDIRECT_STATUSES = [301, 302] as const;
export type RedirectStatus = (typeof REDIRECT_STATUSES)[number];
export const PATH_MAX = 255;
/** A chain longer than this is treated as a loop. */
export const MAX_HOPS = 10;
export const IMPORT_MAX_ROWS = 500;

export const isRedirectStatus = (value: unknown): value is RedirectStatus => value === 301 || value === 302;

/** Our own sections a redirect may never start or end in. */
const RESERVED = /^\/(admin|api|_next)(\/|$)/;
/** Letters, digits and `-._~%/` only (a Hindi slug arrives percent-encoded). */
const SAFE = /^\/[A-Za-z0-9\-._~%/]*$/;

/** `/en/services/x` → `{ locale: "en", path: "/services/x" }`; `/hi` → `/`. */
export function stripLocale(pathname: string): { locale: "en" | "hi" | null; path: string } {
  const match = /^\/(en|hi)(\/.*)?$/.exec(pathname);
  if (!match) return { locale: null, path: pathname };
  return { locale: match[1] as "en" | "hi", path: match[2] ?? "/" };
}

/**
 * A typed path made canonical: trimmed, locale dropped, trailing `/` dropped. Null when it isn't a
 * site path we can redirect (not starting with `/`, `//`, a query or fragment, odd characters,
 * too long, or under /admin, /api, /_next).
 */
export function normalizePath(input: string): string | null {
  let path = input.trim();
  if (!path.startsWith("/") || path.includes("//") || !SAFE.test(path)) return null;
  path = stripLocale(path).path;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path.length > PATH_MAX || RESERVED.test(path)) return null;
  return path;
}

/** The rows as a map: from → target and status. */
export type RedirectMap = Map<string, { to: string; status: RedirectStatus }>;

/**
 * Adds or replaces `from → to` keeping every chain one hop long: a target that itself redirects is
 * followed (A → B, B → C stores A → C), and every X → A becomes X → C. "loop" when the chain comes
 * back to `from` or runs past MAX_HOPS; the map is then unchanged.
 */
export function addRedirect(map: RedirectMap, from: string, to: string, status: RedirectStatus): "loop" | null {
  let target = to;
  for (let hops = 0; target !== from; hops++) {
    const next = map.get(target);
    if (!next) break;
    if (hops >= MAX_HOPS) return "loop";
    target = next.to;
  }
  if (target === from) return "loop";
  map.set(from, { to: target, status });
  for (const row of map.values()) if (row.to === from) row.to = target;
  return null;
}

export type RedirectChanges = {
  inserts: { from: string; to: string; status: RedirectStatus }[];
  updates: { from: string; to: string; status: RedirectStatus }[];
  deletes: string[];
};

/** What to write to turn `before` into `after`. */
export function diffRedirects(before: RedirectMap, after: RedirectMap): RedirectChanges {
  const changes: RedirectChanges = { inserts: [], updates: [], deletes: [] };
  for (const [from, row] of after) {
    const old = before.get(from);
    if (!old) changes.inserts.push({ from, ...row });
    else if (old.to !== row.to || old.status !== row.status) changes.updates.push({ from, ...row });
  }
  for (const from of before.keys()) if (!after.has(from)) changes.deletes.push(from);
  return changes;
}

export const cloneMap = (map: RedirectMap): RedirectMap => new Map([...map].map(([from, row]) => [from, { ...row }]));

/** Every public address of a service: its page, its booking form and each city × service page. */
export function servicePaths(slug: string): string[] {
  return [`/services/${slug}`, `/app/book/${slug}`, ...CITIES.map((c) => `/${c.key}/${slug}`)];
}

/** The old → new pairs for a slug change. */
export function serviceSlugRedirects(oldSlug: string, newSlug: string): { from: string; to: string }[] {
  const to = servicePaths(newSlug);
  return servicePaths(oldSlug).map((from, i) => ({ from, to: to[i]! }));
}

/** A menu link to the service's page or a city × service page, pointed at the new slug (query and fragment kept). */
function renameLink(link: string, oldSlug: string, newSlug: string): string {
  const match = /^\/([a-z0-9-]+)\/([a-z0-9-]+)\/?([?#].*)?$/.exec(link);
  if (!match || match[2] !== oldSlug) return link;
  const section = match[1]!;
  if (section !== "services" && !CITIES.some((c) => c.key === section)) return link;
  return `/${section}/${newSlug}${match[3] ?? ""}`;
}

/** Menu items pointing at the service follow its new slug. `changed` is false when nothing did. */
export function renameServiceInMenu(content: MenuContent, oldSlug: string, newSlug: string): { content: MenuContent; changed: boolean } {
  let changed = false;
  const rename = (item: MenuItem): MenuItem => {
    let target = item.target;
    if (item.type === "service" && target === oldSlug) target = newSlug;
    if (item.type === "url") target = renameLink(target, oldSlug, newSlug);
    if (target !== item.target) changed = true;
    const next: MenuItem = { ...item, target };
    if (item.children) next.children = item.children.map(rename);
    return next;
  };
  return { content: { ...content, items: content.items.map(rename) }, changed };
}

export type CsvRow = { line: number; from: string; to: string; status: RedirectStatus };
export type CsvProblem = { line: number; reason: "columns" | "from" | "to" | "status" | "same" };

/**
 * `from,to,status` lines (the header and the status are optional; blank lines skipped). Paths are
 * normalised; a bad line is reported with its number and why. Null when there are more than
 * IMPORT_MAX_ROWS rows.
 */
export function parseRedirectCsv(text: string): { rows: CsvRow[]; problems: CsvProblem[] } | null {
  const rows: CsvRow[] = [];
  const problems: CsvProblem[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  let count = 0;
  for (const [i, raw] of lines.entries()) {
    const line = i + 1;
    if (raw.trim() === "") continue;
    const cells = raw.split(",").map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim());
    if (line === 1 && cells[0]?.toLowerCase() === "from") continue;
    if (++count > IMPORT_MAX_ROWS) return null;
    if (cells.length < 2 || cells.length > 3) {
      problems.push({ line, reason: "columns" });
      continue;
    }
    const from = normalizePath(cells[0]!);
    const to = normalizePath(cells[1]!);
    const status = cells[2] ? Number(cells[2]) : 301;
    if (!from || from === "/") problems.push({ line, reason: "from" });
    else if (!to) problems.push({ line, reason: "to" });
    else if (!isRedirectStatus(status)) problems.push({ line, reason: "status" });
    else if (from === to) problems.push({ line, reason: "same" });
    else rows.push({ line, from, to, status });
  }
  return { rows, problems };
}
