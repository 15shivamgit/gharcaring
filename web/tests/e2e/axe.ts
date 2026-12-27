import { createRequire } from "node:module";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

/*
 * axe-core in the browser (P8-T11, guides/06): the copy Lighthouse already installs, found through
 * Lighthouse (the owner chose no extra package). A Lighthouse update that drops it fails here first.
 * Contexts that use it need `bypassCSP: true`, or the injected script is blocked by our CSP.
 */
const lighthouse = createRequire(path.resolve("package.json")).resolve("lighthouse/package.json");
export const AXE_PATH = createRequire(lighthouse).resolve("axe-core/axe.min.js");

/** WCAG 2.0–2.2 A and AA, plus axe's best practices (guides/03 §10). */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export type AxeIssue = { rule: string; impact: string; help: string; nodes: string[] };

/** Runs axe on the page as it is now; answers the issues of the given impacts, one line per node. */
export async function axeIssues(page: Page, impacts: string[] = ["critical", "serious"]): Promise<AxeIssue[]> {
  if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_PATH });
  const violations = await page.evaluate(async (tags) => {
    type Result = { violations: { id: string; impact: string | null; help: string; nodes: { target: unknown[]; failureSummary?: string }[] }[] };
    const axe = (window as unknown as { axe: { run: (context: Document, options: unknown) => Promise<Result> } }).axe;
    const result = await axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
    return result.violations.map((v) => ({
      rule: v.id,
      impact: v.impact ?? "",
      help: v.help,
      nodes: v.nodes.map((n) => `${JSON.stringify(n.target)} — ${(n.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 200)}`),
    }));
  }, TAGS);
  return violations.filter((v) => impacts.includes(v.impact));
}

/** A readable list for the assertion message. */
export function describeIssues(url: string, issues: AxeIssue[]): string {
  return issues.map((i) => `${url}: [${i.impact}] ${i.rule} — ${i.help}\n  ${i.nodes.slice(0, 5).join("\n  ")}`).join("\n");
}

/**
 * No critical or serious issue on the page as it is now, checked from the top: a button half under
 * the sticky header counts as a too-small target.
 */
export async function expectAccessible(page: Page, what: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const issues = await axeIssues(page);
  expect(issues, describeIssues(what, issues)).toEqual([]);
}
