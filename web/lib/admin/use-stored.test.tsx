import { afterEach, describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { stringList, useStored } from "./use-stored";

// AC-T02: the server HTML (and the first client render) use the fallback, so hydration matches.

function Hidden() {
  const [value] = useStored("gc-admin-cols:t", stringList);
  return <span>{value.join(",") || "none"}</span>;
}

afterEach(() => localStorage.clear());

describe("useStored", () => {
  it("renders the fallback on the server even when the device has a value", () => {
    localStorage.setItem("gc-admin-cols:t", JSON.stringify(["amount"]));
    expect(renderToString(<Hidden />)).toBe("<span>none</span>");
  });

  it("stringList keeps only strings", () => {
    expect(stringList(["a", 1, null, "b"])).toEqual(["a", "b"]);
    expect(stringList({})).toEqual([]);
  });
});
