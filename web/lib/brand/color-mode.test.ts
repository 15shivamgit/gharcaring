import { afterEach, describe, expect, it, vi } from "vitest";
import { COLOR_MODE_KEY, COLOR_MODE_SCRIPT, currentColorMode, parseColorMode, setColorMode } from "./color-mode";

// guides/03 §2.1: light / dark kept on the device; no choice follows the phone.

afterEach(() => {
  document.documentElement.classList.remove("dark");
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** Runs the head script against a fake media query; returns the change listener it added. */
function runScript(prefersDark: boolean) {
  const query = { matches: prefersDark, addEventListener: vi.fn() };
  vi.stubGlobal("matchMedia", vi.fn(() => query));
  new Function(COLOR_MODE_SCRIPT)();
  return query;
}

describe("color mode", () => {
  it("parses only light or dark", () => {
    expect(parseColorMode("dark")).toBe("dark");
    expect(parseColorMode("light")).toBe("light");
    expect(parseColorMode("system")).toBeNull();
    expect(parseColorMode(null)).toBeNull();
  });

  it("the head script follows the phone until a choice is stored, and keeps following it live", () => {
    const query = runScript(true);
    expect(document.documentElement).toHaveClass("dark");
    query.matches = false;
    (query.addEventListener.mock.calls[0]![1] as () => void)();
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("a stored choice wins over the phone", () => {
    localStorage.setItem(COLOR_MODE_KEY, "light");
    runScript(true);
    expect(document.documentElement).not.toHaveClass("dark");
    localStorage.setItem(COLOR_MODE_KEY, "dark");
    runScript(false);
    expect(document.documentElement).toHaveClass("dark");
  });

  it("the head script never throws (no storage, no matchMedia)", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(() => new Function(COLOR_MODE_SCRIPT)()).not.toThrow();
    const query = { matches: true, addEventListener: vi.fn() };
    vi.stubGlobal("matchMedia", vi.fn(() => query));
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    new Function(COLOR_MODE_SCRIPT)();
    expect(document.documentElement).toHaveClass("dark");
    getItem.mockRestore();
  });

  it("setColorMode stores the choice and switches the class", () => {
    setColorMode("dark");
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe("dark");
    expect(currentColorMode(document.documentElement)).toBe("dark");
    setColorMode("light");
    expect(currentColorMode(document.documentElement)).toBe("light");
  });

  it("still switches when storage is missing or full", () => {
    setColorMode("dark", document.documentElement, null);
    expect(document.documentElement).toHaveClass("dark");
    const full = { setItem: vi.fn(() => { throw new Error("quota"); }) };
    setColorMode("light", document.documentElement, full);
    expect(document.documentElement).not.toHaveClass("dark");
    const denied = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("denied");
    });
    try {
      setColorMode("dark");
      expect(document.documentElement).toHaveClass("dark");
    } finally {
      denied.mockRestore();
    }
  });
});
