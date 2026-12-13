import { describe, expect, it } from "vitest";
import { lineDiff, pageDiff } from "./diff";

// AC-T11 (09 §7.3 "Versions"): what changed between two versions of a page.

describe("lineDiff", () => {
  it("keeps common lines, removes then adds the changed ones", () => {
    expect(lineDiff("a\nb\nc", "a\nB\nc\nd")).toEqual([
      { op: "same", text: "a" },
      { op: "del", text: "b" },
      { op: "add", text: "B" },
      { op: "same", text: "c" },
      { op: "add", text: "d" },
    ]);
    expect(lineDiff("", "x")).toEqual([{ op: "add", text: "x" }]);
    expect(lineDiff("x\ny", "")).toEqual([
      { op: "del", text: "x" },
      { op: "del", text: "y" },
    ]);
    expect(lineDiff("same", "same")).toEqual([{ op: "same", text: "same" }]);
  });

  it("very long texts aren't compared line by line", () => {
    const long = Array.from({ length: 2_001 }, (_, i) => `l${i}`).join("\n");
    const out = lineDiff(long, "new");
    expect(out).toHaveLength(2_002);
    expect(out.at(-1)).toEqual({ op: "add", text: "new" });
    expect(out.slice(0, -1).every((l) => l.op === "del")).toBe(true);
  });
});

describe("pageDiff", () => {
  it("only the fields that changed; a first version against nothing", () => {
    const v1 = { titleEn: "Refunds", titleHi: "रिफ़ंड", bodyEn: "Rule 1", bodyHi: "नियम 1" };
    const v2 = { ...v1, bodyEn: "Rule 1\nRule 2", seoTitleEn: "Refund policy" };
    expect(pageDiff(v1, v2)).toEqual([
      { field: "bodyEn", lines: [{ op: "same", text: "Rule 1" }, { op: "add", text: "Rule 2" }] },
      { field: "seoTitleEn", lines: [{ op: "add", text: "Refund policy" }] },
    ]);
    expect(pageDiff(v1, v1)).toEqual([]);
    expect(pageDiff(null, v1).map((d) => d.field)).toEqual(["titleEn", "titleHi", "bodyEn", "bodyHi"]);
  });
});
