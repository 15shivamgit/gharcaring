import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";

// AC-T02 (ADR-033): CSV that Excel opens with Hindi intact and never runs as formulas.

describe("csvCell", () => {
  it("empty for null and undefined; numbers as they are", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(499.5)).toBe("499.5");
    expect(csvCell(-5)).toBe("-5");
  });

  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("Patna, Bihar")).toBe('"Patna, Bihar"');
    expect(csvCell('Raju "AC" Sharma')).toBe('"Raju ""AC"" Sharma"');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("text a spreadsheet would run as a formula gets a leading apostrophe", () => {
    for (const text of ["=1+1", "+919876543210", "-2", "@SUM(A1)", "\tx", "\rx"]) expect(csvCell(text).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("=HYPERLINK(\"x\",\"y\")")).toBe('"\'=HYPERLINK(""x"",""y"")"');
    expect(csvCell("राजू")).toBe("राजू");
  });
});

describe("toCsv", () => {
  it("BOM, a header row, CRLF rows and a final line break", () => {
    expect(toCsv(["code", "amount"], [["GC1", 499], ["GC2", null]])).toBe("﻿code,amount\r\nGC1,499\r\nGC2,\r\n");
  });
});
