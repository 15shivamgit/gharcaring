import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { fmt } from "./format";
import { isLocale } from "./config";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("translations", () => {
  it("hi.json and en.json have the same keys", () => {
    expect(keys(hi).sort()).toEqual(keys(en).sort());
  });

  it("no translation is empty", () => {
    const empty = (obj: object) => keys(obj).filter((k) => {
      const value = k.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)[part], obj);
      return typeof value === "string" && value.trim() === "";
    });
    expect(empty(en)).toEqual([]);
    expect(empty(hi)).toEqual([]);
  });
});

describe("fmt", () => {
  it("fills placeholders", () => {
    expect(fmt("From {price}", { price: "₹199" })).toBe("From ₹199");
  });

  it("leaves unknown placeholders visible", () => {
    expect(fmt("Hi {name}", {})).toBe("Hi {name}");
  });
});

describe("isLocale", () => {
  it("accepts only supported locales", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("hi")).toBe(true);
    expect(isLocale("fr")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});
