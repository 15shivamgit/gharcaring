import { isRedirectStatus, stripLocale, type RedirectMap, type RedirectStatus } from "./paths";

/*
 * The proxy's redirect lookup (AC-T21, 09 §7.11). Proxy can't use `use cache` or cache tags, so the
 * whole table lives in process memory: loaded on the first request, reloaded in the background when
 * older than 60 s, and before the next lookup once a save marked it stale (same process). A load that
 * fails or takes over 1 s skips redirects for that request. Hits are counted in memory and written
 * at most every 10 s.
 */

export const MAP_TTL_MS = 60_000;
export const LOAD_TIMEOUT_MS = 1_000;
export const FLUSH_EVERY_MS = 10_000;

export type RedirectRow = { from: string; to: string; status: number };
export type HitCount = { from: string; hits: number; lastHitAt: Date };

export type RedirectStore = {
  load: () => Promise<RedirectRow[]>;
  flush: (hits: HitCount[]) => Promise<void>;
};

type State = {
  map: RedirectMap | null;
  loadedAt: number;
  stale: boolean;
  loading: Promise<RedirectMap | null> | null;
  hits: Map<string, HitCount>;
  timer: ReturnType<typeof setTimeout> | null;
};

const STATE_KEY = "gharcareRedirects";
const g = globalThis as unknown as { [STATE_KEY]?: State };

function state(): State {
  g[STATE_KEY] ??= { map: null, loadedAt: 0, stale: false, loading: null, hits: new Map(), timer: null };
  return g[STATE_KEY];
}

/** After a save: the next lookup in this process reloads first. */
export function markRedirectsStale(): void {
  state().stale = true;
}

/** Tests: forget the map, the counts and any pending write. */
export function resetRedirectRuntime(): void {
  const s = state();
  if (s.timer) clearTimeout(s.timer);
  g[STATE_KEY] = undefined;
}

function toMap(rows: RedirectRow[]): RedirectMap {
  const map: RedirectMap = new Map();
  for (const row of rows) if (isRedirectStatus(row.status)) map.set(row.from, { to: row.to, status: row.status });
  return map;
}

function reload(store: RedirectStore, now: number): Promise<RedirectMap | null> {
  const s = state();
  if (s.loading) return s.loading;
  s.stale = false;
  s.loading = store
    .load()
    .then((rows) => {
      s.map = toMap(rows);
      s.loadedAt = now;
      return s.map;
    })
    .catch((error: unknown) => {
      console.error("[redirects] load failed", error instanceof Error ? error.message : error);
      return null;
    })
    .finally(() => {
      s.loading = null;
    });
  return s.loading;
}

/** The map to use now; null when it isn't available within LOAD_TIMEOUT_MS. */
async function currentMap(store: RedirectStore, now: number): Promise<RedirectMap | null> {
  const s = state();
  if (s.map && !s.stale) {
    if (now - s.loadedAt > MAP_TTL_MS) void reload(store, now);
    return s.map;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), LOAD_TIMEOUT_MS);
  });
  const map = await Promise.race([reload(store, now), timeout]);
  clearTimeout(timer);
  return map;
}

function countHit(store: RedirectStore, from: string, at: Date): void {
  const s = state();
  const hit = s.hits.get(from);
  if (hit) {
    hit.hits++;
    hit.lastHitAt = at;
  } else s.hits.set(from, { from, hits: 1, lastHitAt: at });
  if (s.timer) return;
  s.timer = setTimeout(() => void flushHits(store), FLUSH_EVERY_MS);
  s.timer.unref?.();
}

/** Writes the counted hits now (also used by the timer). */
export async function flushHits(store: RedirectStore): Promise<void> {
  const s = state();
  if (s.timer) clearTimeout(s.timer);
  s.timer = null;
  const hits = [...s.hits.values()];
  s.hits.clear();
  if (hits.length === 0) return;
  try {
    await store.flush(hits);
  } catch (error) {
    console.error("[redirects] hit count failed", error instanceof Error ? error.message : error);
  }
}

/**
 * Where a request for `pathname` should go, or null. A path with a locale keeps it; a bare path
 * goes to `fallbackLocale` (the saved language) in the same hop. The caller keeps the query string.
 */
export async function findRedirect(
  store: RedirectStore,
  pathname: string,
  fallbackLocale: string,
  now = Date.now(),
): Promise<{ pathname: string; status: RedirectStatus } | null> {
  const { locale, path } = stripLocale(pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);
  if (path === "/") return null;
  const map = await currentMap(store, now);
  const hit = map?.get(path);
  if (!hit) return null;
  countHit(store, path, new Date(now));
  const to = hit.to === "/" ? "" : hit.to;
  return { pathname: `/${locale ?? fallbackLocale}${to}`, status: hit.status };
}
