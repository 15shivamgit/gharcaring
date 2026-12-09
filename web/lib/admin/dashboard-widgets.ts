import type { StaffRole } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";

/*
 * Dashboard v2 (AC-T03, 09 §4 "Widgets per role"): which widgets each staff role sees, and the
 * small sums and shapes the widgets draw (trend arrows, sparklines, the mini map). Pure, so the
 * page and the tests share it. The data functions still check their own permissions.
 */

export const DASHBOARD_WIDGETS = ["kpis", "revenue", "attention", "partnersNow", "todayBreakdown", "weekly", "fieldAgent", "finance", "content"] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number];

const OPS: readonly StaffRole[] = ["super_admin", "ops_manager", "ops_agent"];
const LEADS: readonly StaffRole[] = ["super_admin", "ops_manager"];

/** The 09 §4 table. */
export const WIDGET_ROLES: Record<DashboardWidget, readonly StaffRole[]> = {
  kpis: [...OPS, "finance"],
  revenue: [...LEADS, "finance"],
  attention: OPS,
  partnersNow: OPS,
  todayBreakdown: LEADS,
  weekly: LEADS,
  fieldAgent: ["field_agent"],
  finance: ["finance"],
  content: ["content_editor"],
};

export function dashboardWidgets(role: StaffRole | null | undefined): ReadonlySet<DashboardWidget> {
  return new Set(role ? DASHBOARD_WIDGETS.filter((w) => WIDGET_ROLES[w].includes(role)) : []);
}

export type Trend = { kind: "up" | "down" | "same"; percent: number } | { kind: "none" };

/** Today against the same weekday last week; "none" when last week had nothing to compare with. */
export function trend(today: number, lastWeek: number): Trend {
  if (lastWeek <= 0) return { kind: "none" };
  const percent = Math.round((Math.abs(today - lastWeek) / lastWeek) * 100);
  if (today === lastWeek || percent === 0) return { kind: "same", percent: 0 };
  return { kind: today > lastWeek ? "up" : "down", percent };
}

/** An SVG path through `values`, left to right, highest value at the top; flat along the bottom when all are 0. */
export function sparklinePath(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) return "";
  const max = Math.max(...values);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const y = (v: number) => (max > 0 ? height - (v / max) * height : height);
  const round = (n: number) => Math.round(n * 10) / 10;
  return values.map((v, i) => `${i === 0 ? "M" : "L"}${round(values.length > 1 ? i * step : width / 2)} ${round(y(v))}`).join(" ");
}

export type MapPoint<K extends string> = { lat: number; lng: number; kind: K };

/**
 * Places points inside a `width` × `height` box (minus `pad`) relative to each other: the same
 * scale on both axes (longitude shrunk by cos(latitude)), centred. One point sits in the middle.
 */
export function projectPoints<K extends string>(points: readonly MapPoint<K>[], width: number, height: number, pad: number) {
  if (points.length === 0) return [];
  const midLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const k = Math.cos((midLat * Math.PI) / 180);
  const xs = points.map((p) => p.lng * k);
  const ys = points.map((p) => p.lat);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  const scale = spanX === 0 && spanY === 0 ? 0 : Math.min(spanX > 0 ? innerW / spanX : Infinity, spanY > 0 ? innerH / spanY : Infinity);
  const offX = (innerW - spanX * scale) / 2;
  const offY = (innerH - spanY * scale) / 2;
  const round = (n: number) => Math.round(n * 10) / 10;
  return points.map((p, i) => ({
    kind: p.kind,
    x: round(pad + offX + (xs[i]! - minX) * scale),
    y: round(pad + offY + (maxY - ys[i]!) * scale),
  }));
}

/** Monday of the IST week that `today` (YYYY-MM-DD) is in. */
export function weekStart(today: string): string {
  const day = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(today, -((day + 6) % 7));
}

/** The `?city=` filter, if it is one of the cities this staff member may pick. */
export function pickCity(param: string | string[] | undefined, allowed: readonly string[]): string | null {
  const city = typeof param === "string" ? param : undefined;
  return city && allowed.includes(city) ? city : null;
}

/** The first `top` rows as they are, the rest added up into one "other" row (null when there is no rest). */
export function topWithOther<T extends { n: number }>(rows: readonly T[], top: number): { rows: T[]; other: number | null } {
  const sorted = [...rows].sort((a, b) => b.n - a.n);
  const rest = sorted.slice(top);
  return { rows: sorted.slice(0, top), other: rest.length > 0 ? rest.reduce((s, r) => s + r.n, 0) : null };
}
