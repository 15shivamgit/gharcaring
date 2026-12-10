import { describe, expect, it } from "vitest";
import { audienceInput, broadcastInput, templateInput } from "./comms";

// AC-T08 (09 §6.6): template and broadcast input.

const texts = { titleEn: " Hello ", titleHi: "नमस्ते", bodyEn: "Body", bodyHi: "संदेश" };

describe("template input", () => {
  it("trims, needs both languages, limits lengths", () => {
    expect(templateInput.parse({ ...texts, note: "  why  " })).toEqual({ ...texts, titleEn: "Hello", note: "why" });
    expect(templateInput.safeParse({ ...texts, titleHi: "  " }).success).toBe(false);
    expect(templateInput.safeParse({ ...texts, titleEn: "x".repeat(81) }).success).toBe(false);
    expect(templateInput.safeParse({ ...texts, bodyEn: "x".repeat(241) }).success).toBe(false);
    expect(templateInput.safeParse({ ...texts, note: "x".repeat(201) }).success).toBe(false);
    expect(templateInput.safeParse({ ...texts, extra: 1 }).success).toBe(false);
  });
});

describe("broadcast input", () => {
  const skill = "0193a5e2-7c4b-7d3e-9f00-123456789abc";
  const base = { to: "partners", ...texts };

  it("defaults to all cities and skills; an optional internal link and time", () => {
    expect(broadcastInput.parse(base)).toMatchObject({ cities: [], skills: [], titleEn: "Hello" });
    expect(broadcastInput.parse({ ...base, cities: [" Begusarai "], skills: [skill], link: " /app/book/ac-repair ", sendAt: "2026-12-12T18:30:00+05:30" })).toMatchObject({
      cities: ["Begusarai"],
      link: "/app/book/ac-repair",
    });
    expect(broadcastInput.parse({ ...base, link: "" }).link).toBe("");
  });

  it("refuses external links, bad times, skills for customers, long texts", () => {
    for (const link of ["https://evil.example", "//evil.example", "app/x", "/a b"]) expect(broadcastInput.safeParse({ ...base, link }).success).toBe(false);
    expect(broadcastInput.safeParse({ ...base, sendAt: "tomorrow" }).success).toBe(false);
    expect(broadcastInput.safeParse({ ...base, to: "customers", skills: [skill] }).success).toBe(false);
    expect(broadcastInput.safeParse({ ...base, skills: ["not-a-uuid"] }).success).toBe(false);
    expect(broadcastInput.safeParse({ ...base, titleEn: "x".repeat(61) }).success).toBe(false);
    expect(broadcastInput.safeParse({ ...base, bodyHi: "x".repeat(201) }).success).toBe(false);
  });

  it("the audience alone ignores the rest", () => {
    expect(audienceInput.parse({ to: "customers", titleEn: "x" })).toEqual({ to: "customers", cities: [], skills: [] });
    expect(audienceInput.safeParse({ to: "all" }).success).toBe(false);
  });
});
