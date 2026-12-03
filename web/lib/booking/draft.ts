/*
 * Booking wizard draft (P2-T05/T06), kept per service in sessionStorage so a refresh or
 * back/forward between steps keeps what the customer entered. Photos are Blobs and live in
 * IndexedDB (lib/booking/photo-store.ts). Browser only.
 */

export type BookingDraft = {
  /** English text of the picked quick-pick issues (stored as `issue_tags`). */
  issues: string[];
  note: string;
  /** Idempotency key for createBooking (06 §9); one per wizard run. */
  requestId: string;
  /** Step 2 / step 3 choices. */
  addressId?: string;
  date?: string;
  slot?: string;
};

const key = (service: string) => `gc-book:${service}`;

function emptyDraft(): BookingDraft {
  return { issues: [], note: "", requestId: crypto.randomUUID() };
}

export function loadDraft(service: string): BookingDraft {
  try {
    const raw = sessionStorage.getItem(key(service));
    if (!raw) return emptyDraft();
    const value = JSON.parse(raw) as Partial<BookingDraft>;
    return {
      issues: Array.isArray(value.issues) ? value.issues.filter((i): i is string => typeof i === "string").slice(0, 10) : [],
      note: typeof value.note === "string" ? value.note.slice(0, 500) : "",
      requestId: typeof value.requestId === "string" ? value.requestId : crypto.randomUUID(),
      addressId: typeof value.addressId === "string" ? value.addressId : undefined,
      date: typeof value.date === "string" ? value.date : undefined,
      slot: typeof value.slot === "string" ? value.slot : undefined,
    };
  } catch {
    return emptyDraft();
  }
}

export function saveDraft(service: string, draft: BookingDraft): void {
  try {
    sessionStorage.setItem(key(service), JSON.stringify(draft));
  } catch {
    // storage full / disabled: the wizard still works within the page
  }
}

/** Merge a change into the stored draft and return the result. */
export function updateDraft(service: string, change: Partial<BookingDraft>): BookingDraft {
  const next = { ...loadDraft(service), ...change };
  saveDraft(service, next);
  return next;
}

export function clearDraft(service: string): void {
  try {
    sessionStorage.removeItem(key(service));
  } catch {
    // ignore
  }
}
