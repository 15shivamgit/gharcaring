import { describe, expect, it } from "vitest";
import { jsonLdHtml } from "./json-ld";

describe("jsonLdHtml", () => {
  it("never lets CMS text end the script element", () => {
    const html = jsonLdHtml({ text: "</script><script>alert(1)</script> & <!-- x -->" });
    expect(html).not.toMatch(/[<>&]/);
    expect(html).toBe('{"text":"\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e \\u0026 \\u003c!-- x --\\u003e"}');
  });

  it("escapes line and paragraph separators", () => {
    expect(jsonLdHtml({ a: "x\u2028y\u2029z" })).toBe('{"a":"x\\u2028y\\u2029z"}');
  });

  it("is still the same JSON", () => {
    const data = { "@type": "FAQPage", mainEntity: [{ name: "Fee <₹199> & more", text: "a\u2028b" }] };
    expect(JSON.parse(jsonLdHtml(data))).toEqual(data);
  });
});
