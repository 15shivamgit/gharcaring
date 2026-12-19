import { toCsv } from "@/lib/export/csv";

/*
 * Audit log viewer (AC-T16, 09 §6.8): what a row's Details show, and whose entries a city-scoped
 * ops manager sees. Pure.
 */

export const AUDIT_PAGE_SIZE = 50;
/** The shared export cap (components/admin/kit/export-menu.tsx EXPORT_CAP). */
export const AUDIT_CSV_MAX = 10_000;
const MAX_VALUE = 200;
const MAX_LINES = 100;

export type AuditLine = { path: string; before: string; after: string };
export type AuditField = { path: string; value: string };
export type AuditDetails = { changes: AuditLine[]; fields: AuditField[] };

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Nested objects become dotted paths; arrays and other values are leaves. */
function flatten(value: unknown, prefix = "", out = new Map<string, unknown>()): Map<string, unknown> {
  if (isPlain(value) && Object.keys(value).length > 0) {
    for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (value !== undefined) {
    out.set(prefix || "value", value);
  }
  return out;
}

export function showValue(v: unknown): string {
  if (v === undefined) return "—";
  const text = typeof v === "string" ? v : JSON.stringify(v);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
}

/** `before` / `after` → the changed fields only; every other key of the payload → plain fields. */
export function auditDetails(payload: unknown): AuditDetails {
  if (!isPlain(payload)) return { changes: [], fields: payload == null ? [] : [{ path: "value", value: showValue(payload) }] };
  const { before, after, ...rest } = payload;
  const changes: AuditLine[] = [];
  if ("before" in payload || "after" in payload) {
    const a = flatten(before);
    const b = flatten(after);
    for (const path of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(path);
      const y = b.get(path);
      if (JSON.stringify(x) !== JSON.stringify(y)) changes.push({ path, before: showValue(x), after: showValue(y) });
    }
  }
  const fields = [...flatten(rest)].map(([path, value]) => ({ path, value: showValue(value) }));
  return { changes: changes.slice(0, MAX_LINES), fields: fields.slice(0, MAX_LINES) };
}

export type StaffScope = { userId: string; cities: string[] };

/**
 * Whose entries a viewer sees: null = everyone's (a super admin, or staff with every city);
 * otherwise their own and those of staff whose cities are all inside the viewer's.
 */
export function visibleAuditors(viewer: { userId: string; role: string; cities: string[] }, staff: StaffScope[]): string[] | null {
  if (viewer.role === "super_admin" || viewer.cities.length === 0) return null;
  const mine = new Set(viewer.cities);
  const ids = staff.filter((s) => s.cities.length > 0 && s.cities.every((c) => mine.has(c))).map((s) => s.userId);
  return [...new Set([viewer.userId, ...ids])];
}

/** The CSV of the filtered rows (super admin); cells are made formula-safe by toCsv. */
export function auditCsv(rows: { createdAt: string; staff: string; action: string; targetTable: string; targetId: string | null; payload: unknown }[]): string {
  return toCsv(
    ["time_utc", "staff", "action", "target_table", "target_id", "payload"],
    rows.map((r) => [r.createdAt, r.staff, r.action, r.targetTable, r.targetId ?? "", r.payload == null ? "" : JSON.stringify(r.payload)]),
  );
}

export type AuditFilters = { staff: string | null; action: string | null; table: string | null; target: string | null; from: string | null; to: string | null; page: number };

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
function pick(v: unknown, re: RegExp, max: number): string | null {
  const s = one(v);
  return typeof s === "string" && s.length <= max && re.test(s) ? s : null;
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The viewer's URL filters; anything malformed is dropped. */
export function parseAuditFilters(query: Record<string, unknown>): AuditFilters {
  const page = Number(one(query.page));
  return {
    staff: pick(query.staff, /^[\w-]+$/, 36),
    action: pick(query.action, /^[a-z0-9_.]+$/, 60),
    table: pick(query.table, /^[a-z0-9_]+$/, 60),
    target: pick(query.target, /^[\w-]+$/, 36),
    from: pick(query.from, DAY, 10),
    to: pick(query.to, DAY, 10),
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

/** An IST day's first instant, and the instant after the IST day `to` ends. */
export function istDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+05:30`);
}
export function istDayEnd(day: string): Date {
  return new Date(istDayStart(day).getTime() + 24 * 60 * 60_000);
}

/** The URL of a filtered view (page 1 unless given). */
export function auditHref(base: string, f: Partial<AuditFilters>): string {
  const q = new URLSearchParams();
  for (const key of ["staff", "action", "table", "target", "from", "to"] as const) {
    const v = f[key];
    if (v) q.set(key, v);
  }
  if (f.page && f.page > 1) q.set("page", String(f.page));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
