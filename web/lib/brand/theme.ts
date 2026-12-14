import { z } from "zod";

/*
 * Theme & branding (AC-T20, 09 §7.9, ADR-024). Staff pick a colour preset and, for a festival, an
 * accent with a schedule; free colour pickers are never offered. Every preset and accent here is
 * checked by lib/brand/theme.test.ts: each text / background pair the site uses must reach WCAG AA
 * (4.5 : 1) in every preset × accent combination, so an edit to a failing colour fails the tests.
 *
 * A preset replaces the navy family (`--color-navy-*`: header, buttons, links, footer); an accent
 * replaces the orange family (`--color-orange-*`: call-to-action buttons, badges, offer banners,
 * highlights) while it runs. The other tokens in app/globals.css never change.
 */

export const NAVY_TOKENS = ["navy-50", "navy-100", "navy-700", "navy-900"] as const;
export const ORANGE_TOKENS = ["orange-50", "orange-500", "orange-700"] as const;
export type Palette<T extends readonly string[]> = Record<T[number], string>;

export const THEME_PRESETS = {
  // Today's colours (app/globals.css): the default.
  navy: { "navy-50": "#eef3f9", "navy-100": "#dce6f2", "navy-700": "#123b69", "navy-900": "#0b2b50" },
  teal: { "navy-50": "#e8f4f3", "navy-100": "#d0e8e5", "navy-700": "#0a403c", "navy-900": "#052c29" },
  royal: { "navy-50": "#eef2fd", "navy-100": "#dce4fa", "navy-700": "#183280", "navy-900": "#0f2156" },
} as const satisfies Record<string, Palette<typeof NAVY_TOKENS>>;
export type ThemePreset = keyof typeof THEME_PRESETS;
export const PRESET_KEYS = Object.keys(THEME_PRESETS) as ThemePreset[];
export const DEFAULT_PRESET: ThemePreset = "navy";

/** The orange in app/globals.css, used whenever no festive accent runs. */
export const BASE_ACCENT: Palette<typeof ORANGE_TOKENS> = { "orange-50": "#fff4e6", "orange-500": "#f28c20", "orange-700": "#b45309" };

export const FESTIVE_ACCENTS = {
  diwali: { "orange-50": "#fff8e1", "orange-500": "#f5a623", "orange-700": "#8f5600" },
  holi: { "orange-50": "#fdeef5", "orange-500": "#f78fc6", "orange-700": "#a3195b" },
  chhath: { "orange-50": "#fff1e6", "orange-500": "#fb8c3c", "orange-700": "#b2400d" },
} as const satisfies Record<string, Palette<typeof ORANGE_TOKENS>>;
export type FestiveAccent = keyof typeof FESTIVE_ACCENTS;
export const ACCENT_KEYS = Object.keys(FESTIVE_ACCENTS) as FestiveAccent[];

/** Tokens that no preset changes (app/globals.css). */
const FIXED = { white: "#ffffff", bg: "#f5f7fa", ink: "#17283d", inkMuted: "#475569" } as const;

/**
 * Light tints written as literal colours on navy surfaces (they don't follow a token, so they are
 * checked against every preset's dark navy here): footer links and texts, the hero's subtitle and
 * highlight, the admin sidebar's muted label.
 */
export const ON_DARK = { footerLink: "#dbe6f2", footerMuted: "#c1d0df", highlight: "#ffb45c", heroText: "#d6e2f0", sidebarMuted: "#9fb3c8" } as const;

export type ContrastPair = { name: string; fg: string; bg: string; min: number };

/** Every text / background pair the site uses with these colours. */
export function contrastPairs(navy: Palette<typeof NAVY_TOKENS>, orange: Palette<typeof ORANGE_TOKENS>): ContrastPair[] {
  const aa = (name: string, fg: string, bg: string): ContrastPair => ({ name, fg, bg, min: 4.5 });
  const pairs: ContrastPair[] = [];
  // Dark surfaces: buttons and the selected state (navy-700), the footer, toasts and the admin
  // sidebar (navy-900), the hero's gradient (both).
  for (const dark of ["navy-700", "navy-900"] as const) {
    pairs.push(aa(`white on ${dark}`, FIXED.white, navy[dark]));
    pairs.push(aa(`hero text on ${dark}`, ON_DARK.heroText, navy[dark]));
    pairs.push(aa(`highlight on ${dark}`, ON_DARK.highlight, navy[dark]));
    pairs.push(aa(`orange-500 eyebrow on ${dark}`, orange["orange-500"], navy[dark]));
  }
  pairs.push(aa("footer link on navy-900", ON_DARK.footerLink, navy["navy-900"]));
  pairs.push(aa("footer text on navy-900", ON_DARK.footerMuted, navy["navy-900"]));
  pairs.push(aa("sidebar label on navy-900", ON_DARK.sidebarMuted, navy["navy-900"]));
  pairs.push(aa("navy-50 on navy-900", navy["navy-50"], navy["navy-900"]));
  pairs.push(aa("navy-100 on navy-900", navy["navy-100"], navy["navy-900"]));
  // Light surfaces: links, outline buttons, chips and info boxes.
  for (const [name, bg] of [["white", FIXED.white], ["bg", FIXED.bg], ["navy-50", navy["navy-50"]], ["navy-100", navy["navy-100"]]] as const) {
    pairs.push(aa(`navy-700 on ${name}`, navy["navy-700"], bg));
  }
  pairs.push(aa("navy-900 on navy-50", navy["navy-900"], navy["navy-50"]));
  pairs.push(aa("ink on navy-50", FIXED.ink, navy["navy-50"]));
  pairs.push(aa("ink on navy-100", FIXED.ink, navy["navy-100"]));
  pairs.push(aa("ink-muted on navy-50", FIXED.inkMuted, navy["navy-50"]));
  // Accent: call-to-action buttons carry dark text; orange-700 is the readable orange text.
  pairs.push(aa("ink on orange-500", FIXED.ink, orange["orange-500"]));
  pairs.push(aa("ink on orange-50", FIXED.ink, orange["orange-50"]));
  for (const [name, bg] of [["white", FIXED.white], ["bg", FIXED.bg], ["orange-50", orange["orange-50"]]] as const) {
    pairs.push(aa(`orange-700 on ${name}`, orange["orange-700"], bg));
  }
  return pairs;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two `#rrggbb` colours (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The pairs below their minimum (empty = the palette passes). */
export function contrastFailures(navy: Palette<typeof NAVY_TOKENS>, orange: Palette<typeof ORANGE_TOKENS>): string[] {
  return contrastPairs(navy, orange)
    .filter((p) => contrastRatio(p.fg, p.bg) < p.min)
    .map((p) => `${p.name}: ${contrastRatio(p.fg, p.bg).toFixed(2)}`);
}

// ── The stored theme (cms_settings "theme") ──

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const instant = z.iso.datetime({ offset: true });

export const themeSchema = z
  .object({
    preset: z.enum(PRESET_KEYS as [ThemePreset, ...ThemePreset[]]),
    /** A media-library picture in place of the house mark (header, footer, sign-in). */
    logoId: z.union([z.literal(""), z.string().regex(UUID)]),
    /**
     * App icon & favicon: the picture chosen (`sourceId`, a media item), the 512 × 512 PNG made
     * from it when saved (`fileId`) and the colour around it in the maskable icon (`background`).
     */
    appIcon: z.object({ sourceId: z.string().regex(UUID), fileId: z.string().regex(UUID), background: z.string().regex(/^#[0-9a-f]{6}$/) }).strict().nullable(),
    festive: z
      .object({ accent: z.enum(ACCENT_KEYS as [FestiveAccent, ...FestiveAccent[]]), startsAt: instant.nullable(), endsAt: instant })
      .strict()
      .refine((f) => !f.startsAt || f.startsAt < f.endsAt, { path: ["endsAt"], message: "window" })
      .nullable(),
  })
  .strict();
export type Theme = z.output<typeof themeSchema>;

export const DEFAULT_THEME: Theme = { preset: DEFAULT_PRESET, logoId: "", appIcon: null, festive: null };

/** A stored value, or the default if missing or no longer valid. */
export function parseTheme(value: unknown): Theme {
  const r = themeSchema.safeParse(value);
  return r.success ? r.data : DEFAULT_THEME;
}

/** The festive accent running at `now`, if any. */
export function activeAccent(theme: Theme, now: Date): FestiveAccent | null {
  const f = theme.festive;
  if (!f) return null;
  const t = now.getTime();
  return (!f.startsAt || new Date(f.startsAt).getTime() <= t) && t < new Date(f.endsAt).getTime() ? f.accent : null;
}

export const THEME_CACHE_MIN = 60;
export const THEME_CACHE_MAX = 3600;

/** Seconds until the accent starts or ends (60 s – 1 h), so it switches on time without a cron. */
export function secondsToThemeEdge(theme: Theme, now: Date): number {
  const t = now.getTime();
  const edges = [theme.festive?.startsAt, theme.festive?.endsAt].filter((e): e is string => Boolean(e)).map((e) => new Date(e).getTime()).filter((e) => e > t);
  if (edges.length === 0) return THEME_CACHE_MAX;
  return Math.min(THEME_CACHE_MAX, Math.max(THEME_CACHE_MIN, Math.ceil((Math.min(...edges) - t) / 1000)));
}

/** The CSS variables a preset and accent set (only those that differ from app/globals.css). */
export function themeVariables(preset: ThemePreset, accent: FestiveAccent | null): Record<string, string> {
  const vars: Record<string, string> = {};
  if (preset !== DEFAULT_PRESET) for (const token of NAVY_TOKENS) vars[`--color-${token}`] = THEME_PRESETS[preset][token];
  if (accent) for (const token of ORANGE_TOKENS) vars[`--color-${token}`] = FESTIVE_ACCENTS[accent][token];
  return vars;
}

/** The root layout's `<style>`: empty for today's colours. Values come from the constants above only. */
export function themeCss(preset: ThemePreset, accent: FestiveAccent | null): string {
  const vars = Object.entries(themeVariables(preset, accent));
  return vars.length ? `:root{${vars.map(([k, v]) => `${k}:${v}`).join(";")}}` : "";
}

/** The browser's toolbar colour (viewport `theme-color`, manifest). */
export const themeColor = (preset: ThemePreset) => THEME_PRESETS[preset]["navy-700"];
