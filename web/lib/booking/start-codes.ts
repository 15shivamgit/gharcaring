/*
 * The start code kept on the customer's phone (P3-T11, 06 §9): the booking detail saves it while
 * it is shown and forgets it once it isn't, and the offline page shows what is saved — so the
 * customer can still read it out when the technician is at the door and the network is down.
 * Their own code on their own phone; signing out clears it. Storage failures are ignored.
 */

const KEY = "gc-start-codes";
/** Bookings are made up to 14 days ahead; anything older than this is stale. */
export const START_CODE_MAX_AGE_MS = 15 * 24 * 60 * 60 * 1000;

export type SavedStartCode = {
  bookingId: string;
  /** The booking ID people see, e.g. GC2612-00042. */
  bookingCode: string;
  /** Service name in the language the page was in. */
  service: string;
  code: string;
  savedAt: number;
};

function isSaved(v: unknown): v is SavedStartCode {
  const s = v as SavedStartCode;
  return (
    typeof v === "object" &&
    v !== null &&
    typeof s.bookingId === "string" &&
    typeof s.bookingCode === "string" &&
    typeof s.service === "string" &&
    typeof s.code === "string" &&
    /^\d{4}$/.test(s.code) &&
    typeof s.savedAt === "number"
  );
}

/** The raw stored value — a string, so it can be a `useSyncExternalStore` snapshot. */
export function readStartCodesRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * Valid, unexpired codes from a raw value, newest first. The clock is read only when there is
 * something to check, so the offline page can prerender (its server snapshot is null).
 */
export function parseStartCodes(raw: string | null, now?: number): SavedStartCode[] {
  if (!raw) return [];
  const at = now ?? Date.now();
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(isSaved).filter((s) => at - s.savedAt < START_CODE_MAX_AGE_MS).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function write(list: SavedStartCode[]) {
  try {
    if (list.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // private mode / storage full: the page itself still shows the code
  }
}

export function saveStartCode(entry: Omit<SavedStartCode, "savedAt">, now: number = Date.now()) {
  const others = parseStartCodes(readStartCodesRaw(), now).filter((s) => s.bookingId !== entry.bookingId);
  write([{ ...entry, savedAt: now }, ...others]);
}

/** Drops this booking's code (and any expired ones). */
export function forgetStartCode(bookingId: string, now: number = Date.now()) {
  const raw = readStartCodesRaw();
  if (raw === null) return;
  write(parseStartCodes(raw, now).filter((s) => s.bookingId !== bookingId));
}

export function clearStartCodes() {
  write([]);
}
