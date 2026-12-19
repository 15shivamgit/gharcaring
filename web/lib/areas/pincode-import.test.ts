import { describe, expect, it } from "vitest";
import { parsePincodeLines, PINCODE_IMPORT_MAX_LINES } from "./pincode-import";

// P4-T05 (09 §6.4): staff's PIN list import.

describe("parsePincodeLines", () => {
  it("reads rows, skips a header and blank lines, names the city as stored", () => {
    const text = "\uFEFFpincode,city,active\r\n851101,Begusarai\n\n 851 129 ; patna ; no\n\"848101\"\t\"बेगूसराय\"\tyes\n";
    expect(parsePincodeLines(text)).toEqual({
      rows: [
        { pincode: "851101", city: "Begusarai", isActive: true },
        { pincode: "851129", city: "Patna", isActive: false },
        { pincode: "848101", city: "Begusarai", isActive: true },
      ],
      skipped: [],
      tooMany: false,
    });
  });

  it("gives each bad line a reason; a repeated PIN keeps the first", () => {
    const text = ["851101,Begusarai,1", "051101,Begusarai", "85110,Begusarai", "851102,Delhi", "851103,Patna,maybe", "851101,Patna,0", "851104,Patna,1,extra", "851105,Patna,1,"].join("\n");
    const { rows, skipped } = parsePincodeLines(text);
    expect(rows).toEqual([
      { pincode: "851101", city: "Begusarai", isActive: true },
      { pincode: "851105", city: "Patna", isActive: true },
    ]);
    expect(skipped).toEqual([
      { line: 2, reason: "pincode" },
      { line: 3, reason: "pincode" },
      { line: 4, reason: "city" },
      { line: 5, reason: "active" },
      { line: 6, reason: "repeat" },
      { line: 7, reason: "columns" },
    ]);
  });

  it("a first line that starts with a digit is data, and a lone PIN lacks a city", () => {
    expect(parsePincodeLines("851101").skipped).toEqual([{ line: 1, reason: "city" }]);
    expect(parsePincodeLines("").rows).toEqual([]);
  });

  it(`stops past ${PINCODE_IMPORT_MAX_LINES} lines`, () => {
    const lines = Array.from({ length: PINCODE_IMPORT_MAX_LINES + 1 }, (_, i) => `${851000 + i},Begusarai`);
    expect(parsePincodeLines(lines.join("\n")).tooMany).toBe(true);
    expect(parsePincodeLines(lines.slice(1).join("\n")).tooMany).toBe(false);
  });
});
