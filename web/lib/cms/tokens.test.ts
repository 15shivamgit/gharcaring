import { describe, expect, it } from "vitest";
import { CONDITIONS, LONG_LINE, STATIC_TOKENS, checkTemplate, longLines, parseTemplate, placeholders, renderTemplate, templateErrors, tokenCatalogue, type TokenValues } from "./tokens";

// AC-T24 (09 §7.8): the token syntax, filling in, the placeholder guard and lint.

const values: TokenValues = {
  tokens: { warranty_days: "30", support_phone: null, late_cancel_fee: "₹49", "business.name": "Ghar_Care *Ltd*" },
  conditions: { "payment.online_enabled": true, "late_cancel_fee.next_booking": false },
  labels: { warranty_days: "Warranty (days)", support_phone: "Support phone", late_cancel_fee: "Late-cancel fee" },
};

describe("parseTemplate", () => {
  it("gives text, tokens and nested ifs", () => {
    expect(parseTemplate("A {{ warranty_days }} {{#if x}}B{{#IF y}}C{{/if}}{{/if}} D")).toEqual({
      nodes: [
        { kind: "text", text: "A " },
        { kind: "token", name: "warranty_days" },
        { kind: "text", text: " " },
        { kind: "if", name: "x", children: [{ kind: "text", text: "B" }, { kind: "if", name: "y", children: [{ kind: "text", text: "C" }] }] },
        { kind: "text", text: " D" },
      ],
      errors: [],
    });
  });

  it("reports an open if (its content kept), a stray /if and malformed braces", () => {
    expect(parseTemplate("{{#if x}}kept").errors).toEqual(["unclosed"]);
    expect(parseTemplate("a{{/if}}b")).toEqual({ nodes: [{ kind: "text", text: "a" }, { kind: "text", text: "b" }], errors: ["stray"] });
    expect(parseTemplate("{{ Two Words }}").errors).toEqual(["unknown:Two Words"]);
    expect(parseTemplate("")).toEqual({ nodes: [], errors: [] });
  });
});

describe("renderTemplate", () => {
  it("fills values (Markdown-escaped), shows ifs whose condition holds, keeps unknown names", () => {
    expect(renderTemplate("{{warranty_days}} days · {{business.name}}", values)).toBe("30 days · Ghar\\_Care \\*Ltd\\*");
    expect(renderTemplate("{{#if payment.online_enabled}}online{{/if}}{{#if late_cancel_fee.next_booking}}next{{/if}}", values)).toBe("online");
    // A token as a condition: true when it has a value.
    expect(renderTemplate("{{#if warranty_days}}w{{/if}}{{#if support_phone}}p{{/if}}{{#if nope}}n{{/if}}", values)).toBe("w");
    expect(renderTemplate("{{nope}} {{#if x}}", values)).toBe("{{nope}} ");
  });

  it("a missing value: nothing on the site, [OWNER: label] when checking", () => {
    expect(renderTemplate("Call {{support_phone}}", values)).toBe("Call ");
    expect(renderTemplate("Call {{support_phone}}", values, "check")).toBe("Call [OWNER: Support phone]");
    expect(renderTemplate("{{x}}", { tokens: { x: "" }, conditions: {}, labels: {} }, "check")).toBe("[OWNER: x]");
  });
});

describe("guard and lint", () => {
  it("templateErrors names unknown tokens and conditions once, with broken ifs", () => {
    expect(templateErrors("{{a}} {{a}} {{#if b}}{{warranty_days}}{{#if payment.online_enabled}}{{/if}}{{/if}}{{/if}}", values)).toEqual(["stray", "unknown:a", "unknown:b"]);
    expect(templateErrors("{{#if support_phone}}x{{/if}}", values)).toEqual([]);
  });

  it("placeholders and checkTemplate", () => {
    expect(placeholders("[OWNER: phone] and [OWNER: name]\n[OWNER: split\n]")).toEqual(["[OWNER: phone]", "[OWNER: name]"]);
    expect(checkTemplate("{{support_phone}} {{zzz}} [OWNER: GSTIN]", values)).toEqual({ placeholders: ["[OWNER: Support phone]", "[OWNER: GSTIN]"], errors: ["unknown:zzz"] });
  });

  it("longLines counts lines over the limit", () => {
    expect(longLines(`${"x".repeat(LONG_LINE + 1)}\nshort\n${"y".repeat(LONG_LINE)}`)).toBe(1);
    expect(placeholders("all filled")).toEqual([]);
  });
});

describe("tokenCatalogue", () => {
  it("static tokens, then each service's fee and rate card items", () => {
    const list = tokenCatalogue([{ slug: "ac-repair", name: { en: "AC Repair", hi: "AC रिपेयर" }, rateCard: [{ key: "gas_refill", en: "Gas refill", hi: "गैस भरना" }] }]);
    expect(list.slice(0, STATIC_TOKENS.length)).toEqual(STATIC_TOKENS);
    expect(list.slice(STATIC_TOKENS.length)).toEqual([
      { name: "fee.ac-repair", en: "AC Repair: inspection fee", hi: "AC रिपेयर: जाँच फ़ीस" },
      { name: "rate.ac-repair.gas_refill", en: "AC Repair: Gas refill", hi: "AC रिपेयर: गैस भरना" },
    ]);
    expect(CONDITIONS.map((c) => c.name)).toEqual(["payment.online_enabled", "late_cancel_fee.next_booking"]);
  });
});
