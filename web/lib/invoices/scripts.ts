/*
 * Splits text into script runs for the invoice PDF (ADR-034): Devanagari letters use Noto Sans
 * Devanagari, everything else Noto Sans. Spaces, digits and common punctuation exist in both
 * fonts, so they stay with the run they're in (a Hindi phrase isn't broken at every space).
 */

export type ScriptRun = { script: "deva" | "latin"; text: string };

const DEVANAGARI = /[ऀ-ॿ꣠-ꣿ᳐-᳿‌‍]/;
// Characters both fonts have (checked against the files in assets/fonts).
const NEUTRAL = /[\s0-9,.:;()\-/₹'"!?%+–—#*[\]_|]/;

export function scriptRuns(text: string): ScriptRun[] {
  const runs: ScriptRun[] = [];
  for (const ch of text) {
    const script = DEVANAGARI.test(ch) ? "deva" : NEUTRAL.test(ch) ? null : "latin";
    const last = runs.at(-1);
    if (last && (script === null || script === last.script)) last.text += ch;
    else runs.push({ script: script ?? "latin", text: ch });
  }
  return runs;
}
