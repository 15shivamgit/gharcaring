import type { PageContent } from "@/lib/db/schema/cms";

/*
 * What changed between two versions of a page (AC-T11, 09 §7.3 "Versions"): a line diff per
 * field, from the longest common subsequence of lines. Bodies are at most a few hundred lines;
 * past MAX_LINES a field is shown as all removed + all added instead of being compared.
 */

export type DiffLine = { op: "same" | "add" | "del"; text: string };
export type FieldDiff = { field: keyof PageContent; lines: DiffLine[] };

const MAX_LINES = 2_000;

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  if (a.length > MAX_LINES || b.length > MAX_LINES) {
    return [...a.map((text): DiffLine => ({ op: "del", text })), ...b.map((text): DiffLine => ({ op: "add", text }))];
  }
  // lcs[i][j] = longest common subsequence of a[i..] and b[j..].
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push({ op: "same", text: a[i]! });
      i++;
      j++;
    } else if (i < a.length && (j === b.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      out.push({ op: "del", text: a[i]! });
      i++;
    } else {
      out.push({ op: "add", text: b[j]! });
      j++;
    }
  }
  return out;
}

const FIELDS = ["titleEn", "titleHi", "bodyEn", "bodyHi", "seoTitleEn", "seoTitleHi", "seoDescriptionEn", "seoDescriptionHi"] as const satisfies readonly (keyof PageContent)[];

/** The fields that differ, each with its line diff (unchanged fields left out). */
export function pageDiff(before: PageContent | null, after: PageContent): FieldDiff[] {
  return FIELDS.flatMap((field) => {
    const was = before?.[field] ?? "";
    const now = after[field] ?? "";
    return was === now ? [] : [{ field, lines: lineDiff(was, now) }];
  });
}
