/*
 * Light / dark mode (guides/03 §2.1). The choice lives on the device (localStorage), never on the
 * server, so every page stays cacheable. No choice = follow the phone's setting, live.
 */

export const COLOR_MODE_KEY = "gharcare.colorMode";
export type ColorMode = "light" | "dark";

/** A stored choice, or null for "same as the phone". */
export function parseColorMode(value: unknown): ColorMode | null {
  return value === "light" || value === "dark" ? value : null;
}

/**
 * Runs in <head> before the first paint, so a dark page never flashes white: puts `dark` on <html>
 * for a stored "dark", or for no choice while the phone is in dark mode, and follows the phone's
 * setting until someone picks one. Plain ES5, no imports: it is inlined as text.
 */
export const COLOR_MODE_SCRIPT = `(function(){try{var k=${JSON.stringify(COLOR_MODE_KEY)},m=window.matchMedia("(prefers-color-scheme: dark)"),d=document.documentElement;var a=function(){var s=null;try{s=localStorage.getItem(k)}catch(e){}d.classList.toggle("dark",s==="dark"||(s!=="light"&&m.matches))};a();m.addEventListener("change",a)}catch(e){}})();`;

/** The mode on screen now (the `dark` class the script or the toggle set). */
export function currentColorMode(root: { classList: { contains(name: string): boolean } }): ColorMode {
  return root.classList.contains("dark") ? "dark" : "light";
}

/** Saves the choice and shows it. */
export function setColorMode(mode: ColorMode, root: HTMLElement = document.documentElement, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(COLOR_MODE_KEY, mode);
  } catch {
    // private mode / storage full: still switch for this page
  }
  root.classList.toggle("dark", mode === "dark");
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
