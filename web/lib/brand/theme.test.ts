import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCENT_KEYS,
  BASE_ACCENT,
  CANVAS,
  DARK_BASE_ACCENT,
  DARK_FESTIVE_ACCENTS,
  DARK_FIXED,
  DARK_PRESETS,
  DEFAULT_THEME,
  FESTIVE_ACCENTS,
  LIGHT_NEUTRALS,
  LIGHT_STATUS,
  NAVY_TOKENS,
  ORANGE_TOKENS,
  PRESET_KEYS,
  THEME_PRESETS,
  activeAccent,
  contrastFailures,
  contrastPairs,
  contrastRatio,
  darkContrastPairs,
  parseTheme,
  secondsToThemeEdge,
  themeColor,
  themeCss,
  themeVariables,
  type Theme,
} from "./theme";

const UUID = "01934567-0000-7000-8000-000000000001";
const FILE = "01934567-0000-7000-8000-000000000002";

describe("contrast (WCAG AA for every preset × accent)", () => {
  const accents = [["base", BASE_ACCENT] as const, ...ACCENT_KEYS.map((k) => [k, FESTIVE_ACCENTS[k]] as const)];
  for (const preset of PRESET_KEYS) {
    for (const [name, accent] of accents) {
      it(`${preset} + ${name}: every text / background pair reaches 4.5 : 1`, () => {
        expect(contrastFailures(THEME_PRESETS[preset], accent)).toEqual([]);
      });
    }
  }

  const darkAccents = [["base", DARK_BASE_ACCENT] as const, ...ACCENT_KEYS.map((k) => [k, DARK_FESTIVE_ACCENTS[k]] as const)];
  for (const preset of PRESET_KEYS) {
    for (const [name, accent] of darkAccents) {
      it(`dark mode, ${preset} + ${name}: every text / background pair reaches 4.5 : 1`, () => {
        expect(contrastFailures(DARK_PRESETS[preset], accent, "dark")).toEqual([]);
      });
    }
  }

  it("dark mode checks the pairs the components use", () => {
    const names = darkContrastPairs(DARK_PRESETS.navy, DARK_BASE_ACCENT).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["ink on surface", "navy-700 on navy-50", "on-strong on navy-700", "white on navy-100", "on-accent on orange-500", "on-strong on red-600"]));
    const dim = { ...DARK_PRESETS.navy, "navy-700": "#3d5a80" };
    expect(contrastFailures(dim, DARK_BASE_ACCENT, "dark").some((f) => f.startsWith("navy-700 on surface"))).toBe(true);
  });

  it("the light status colours are app/globals.css's @theme, and readable on bg and their tint", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const light = css.slice(0, css.indexOf(":root.dark {"));
    for (const [t, hex] of Object.entries(LIGHT_STATUS)) expect(light.match(new RegExp(`--color-${t}: (#[0-9a-f]{6});`))?.[1]).toBe(hex);
    const names = contrastPairs(THEME_PRESETS.navy, BASE_ACCENT).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["red-600 on red-50", "red-600 on bg", "white on red-600", "amber-800 on amber-100"]));
  });

  it("the website's canvas is app/globals.css's, readable for every text colour, and plain bg in dark mode", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const light = css.slice(0, css.indexOf(":root.dark {"));
    const dark = css.slice(css.indexOf(":root.dark {"));
    expect(light.match(/--color-canvas: (#[0-9a-f]{6});/)?.[1]).toBe(CANVAS);
    expect(dark.match(/--color-canvas: (#[0-9a-f]{6});/)?.[1]).toBe(DARK_FIXED.bg);
    const names = contrastPairs(THEME_PRESETS.navy, BASE_ACCENT).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["ink on canvas", "ink-muted on canvas", "navy-700 on canvas", "orange-700 on canvas", "green-700 on canvas", "red-600 on canvas"]));
  });

  it("the dark default preset, base accent and neutrals are app/globals.css's :root.dark", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const dark = css.slice(css.indexOf(":root.dark {"));
    const token = (name: string) => dark.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];
    for (const t of NAVY_TOKENS) expect(token(t)).toBe(DARK_PRESETS.navy[t]);
    for (const t of ["orange-50", "orange-700"] as const) expect(token(t)).toBe(DARK_BASE_ACCENT[t]);
    expect(DARK_BASE_ACCENT["orange-500"]).toBe(BASE_ACCENT["orange-500"]);
    expect([token("bg"), token("surface"), token("ink"), token("ink-muted"), token("on-strong")]).toEqual([DARK_FIXED.bg, DARK_FIXED.surface, DARK_FIXED.ink, DARK_FIXED.inkMuted, DARK_FIXED.onStrong]);
    for (const t of ["green-50", "green-700", "red-50", "red-600", "blue-50", "blue-600", "amber-100", "amber-800"] as const) expect(token(t)).toBe(DARK_FIXED[t]);
    expect(css.match(/--color-on-accent: (#[0-9a-f]{6});/)?.[1]).toBe(DARK_FIXED.onAccent);
  });

  it("fails a palette edited to a colour that doesn't contrast", () => {
    const light = { ...THEME_PRESETS.navy, "navy-700": "#4f86c6" };
    expect(contrastFailures(light, BASE_ACCENT)).toContain("white on navy-700: 3.78");
    const pale = { ...BASE_ACCENT, "orange-700": "#f28c20" };
    expect(contrastFailures(THEME_PRESETS.navy, pale).some((f) => f.startsWith("orange-700 on white"))).toBe(true);
  });

  it("checks the pairs the components use", () => {
    const names = contrastPairs(THEME_PRESETS.navy, BASE_ACCENT).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(["white on navy-700", "ink on orange-500", "navy-700 on white", "footer link on navy-900", "orange-500 eyebrow on navy-700"]));
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21);
    expect(contrastRatio("#777777", "#777777")).toBe(1);
  });

  it("the default preset and the base accent are app/globals.css", () => {
    const css = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");
    const token = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];
    for (const t of NAVY_TOKENS) expect(token(t)).toBe(THEME_PRESETS.navy[t]);
    for (const t of ORANGE_TOKENS) expect(token(t)).toBe(BASE_ACCENT[t]);
    for (const [t, value] of Object.entries(LIGHT_NEUTRALS)) expect(token(t)).toBe(value);
  });
});

describe("the stored theme", () => {
  it("falls back to the default when missing or invalid", () => {
    expect(parseTheme(undefined)).toEqual(DEFAULT_THEME);
    expect(parseTheme({ ...DEFAULT_THEME, preset: "pink" })).toEqual(DEFAULT_THEME);
    expect(parseTheme({ ...DEFAULT_THEME, logoId: "x" })).toEqual(DEFAULT_THEME);
    expect(parseTheme({ ...DEFAULT_THEME, extra: 1 })).toEqual(DEFAULT_THEME);
    const full: Theme = {
      preset: "teal",
      logoId: UUID,
      appIcon: { sourceId: UUID, fileId: FILE, background: "#ffffff" },
      festive: { accent: "diwali", startsAt: "2026-11-01T00:00:00.000Z", endsAt: "2026-11-05T00:00:00.000Z" },
    };
    expect(parseTheme(full)).toEqual(full);
    expect(parseTheme({ ...full, appIcon: { ...full.appIcon!, background: "red" } })).toEqual(DEFAULT_THEME);
    // The window must end after it starts.
    expect(parseTheme({ ...full, festive: { ...full.festive!, endsAt: full.festive!.startsAt } })).toEqual(DEFAULT_THEME);
    expect(parseTheme({ ...full, festive: { ...full.festive!, startsAt: null } }).festive?.startsAt).toBeNull();
  });

  it("runs the accent inside its window and caches until the next edge", () => {
    const at = (iso: string) => new Date(iso);
    const theme: Theme = { ...DEFAULT_THEME, festive: { accent: "holi", startsAt: "2027-03-01T00:00:00.000Z", endsAt: "2027-03-03T00:00:00.000Z" } };
    expect(activeAccent(DEFAULT_THEME, at("2027-03-02T00:00:00Z"))).toBeNull();
    expect(activeAccent(theme, at("2027-02-28T23:59:59Z"))).toBeNull();
    expect(activeAccent(theme, at("2027-03-01T00:00:00Z"))).toBe("holi");
    expect(activeAccent(theme, at("2027-03-03T00:00:00Z"))).toBeNull();
    expect(activeAccent({ ...theme, festive: { ...theme.festive!, startsAt: null } }, at("2020-01-01T00:00:00Z"))).toBe("holi");

    expect(secondsToThemeEdge(DEFAULT_THEME, at("2027-03-01T00:00:00Z"))).toBe(3600);
    expect(secondsToThemeEdge(theme, at("2027-02-28T23:50:00Z"))).toBe(600);
    expect(secondsToThemeEdge(theme, at("2027-02-28T23:59:50Z"))).toBe(60);
    expect(secondsToThemeEdge(theme, at("2027-03-02T23:30:00Z"))).toBe(1800);
    expect(secondsToThemeEdge(theme, at("2027-03-04T00:00:00Z"))).toBe(3600);
  });

  it("writes only the variables that differ from today's colours", () => {
    expect(themeCss("navy", null)).toBe("");
    expect(themeVariables("navy", "diwali")).toEqual({ "--color-orange-50": "#fff8e1", "--color-orange-500": "#f5a623", "--color-orange-700": "#8f5600" });
    expect(themeCss("royal", null)).toBe(
      ":root{--color-navy-50:#eef2fd;--color-navy-100:#dce4fa;--color-navy-700:#183280;--color-navy-900:#0f2156}" +
        "html:root.dark{--color-navy-50:#18203d;--color-navy-100:#212c55;--color-navy-700:#a3b6f5;--color-navy-900:#0a1030}",
    );
    expect(themeCss("navy", "holi")).toContain("html:root.dark{--color-orange-50:#3b1528;--color-orange-500:#f78fc6;--color-orange-700:#ff9fd0}");
    expect(themeCss("teal", "chhath")).toContain("--color-navy-700:#0a403c;--color-navy-900:#052c29;--color-orange-50:#fff1e6");
    expect(themeColor("navy")).toBe("#123b69");
    expect(themeColor("teal")).toBe("#0a403c");
  });
});
