import { describe, expect, it } from "vitest";
import { scriptRuns } from "./scripts";

describe("scriptRuns", () => {
  it("keeps a Hindi phrase in one run, spaces and digits included", () => {
    expect(scriptRuns("जाँच शुल्क 199")).toEqual([{ script: "deva", text: "जाँच शुल्क 199" }]);
  });

  it("switches font where the script changes", () => {
    expect(scriptRuns("गैस रिफ़िल (Split AC) · ₹2,450")).toEqual([
      { script: "deva", text: "गैस रिफ़िल (" },
      { script: "latin", text: "Split AC) · ₹2,450" },
    ]);
  });

  it("starts neutral text in Latin and handles empty text", () => {
    expect(scriptRuns("₹199 नकद")).toEqual([
      { script: "latin", text: "₹199 " },
      { script: "deva", text: "नकद" },
    ]);
    expect(scriptRuns("")).toEqual([]);
  });
});
