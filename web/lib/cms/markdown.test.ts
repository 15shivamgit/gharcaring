import { describe, expect, it } from "vitest";
import { markdownText, parseInline, parseMarkdown, safeHref } from "./markdown";

describe("markdownText (AC-T12: FAQ answers in JSON-LD)", () => {
  it("keeps the words, drops the marks; blocks on their own lines", () => {
    expect(markdownText("## Fees\n\nPay **₹199** by `UPI`,\nthen [read more](/faq).\n\n- one\n- *two*\n\n1. first\n\n> quoted")).toBe(
      "Fees\nPay ₹199 by UPI, then read more.\none\ntwo\nfirst\nquoted",
    );
    expect(markdownText("")).toBe("");
  });
});

// AC-T09 (09 §7.3): the CMS Markdown subset, parsed to a tree (never to HTML).

const text = (v: string) => ({ t: "text", v });

describe("safeHref", () => {
  it("keeps site paths, anchors, web, mail and phone links", () => {
    expect(safeHref("/en/services")).toEqual({ href: "/en/services", external: false });
    expect(safeHref("#faq")).toEqual({ href: "#faq", external: false });
    expect(safeHref(" https://example.com/a?b=1 ")).toEqual({ href: "https://example.com/a?b=1", external: true });
    expect(safeHref("http://example.com")).toEqual({ href: "http://example.com/", external: true });
    expect(safeHref("mailto:help@example.com")).toEqual({ href: "mailto:help@example.com", external: false });
    expect(safeHref("tel:+911234567890")).toEqual({ href: "tel:+911234567890", external: false });
  });

  it("refuses scripts, data, protocol-relative, spaces and back-slashes", () => {
    for (const bad of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "//evil.test", "/\\evil.test", "a b", "", "example.com", "ftp://x.test"]) {
      expect(safeHref(bad)).toBeNull();
    }
  });
});

describe("parseInline", () => {
  it("bold, italic, code and escapes", () => {
    expect(parseInline("**Fast** and *safe* or _neat_ `npm i`")).toEqual([
      { t: "strong", c: [text("Fast")] },
      text(" and "),
      { t: "em", c: [text("safe")] },
      text(" or "),
      { t: "em", c: [text("neat")] },
      text(" "),
      { t: "code", v: "npm i" },
    ]);
    expect(parseInline("__bold__ \\*not\\* a\\b")).toEqual([{ t: "strong", c: [text("bold")] }, text(" *not* a\\b")]);
    expect(parseInline("**a *b* c**")).toEqual([{ t: "strong", c: [text("a "), { t: "em", c: [text("b")] }, text(" c")] }]);
  });

  it("delimiters that don't open or close stay as text", () => {
    expect(parseInline("2 * 3 * 4")).toEqual([text("2 * 3 * 4")]);
    expect(parseInline("snake_case_name")).toEqual([text("snake_case_name")]);
    expect(parseInline("_a_b")).toEqual([text("_a_b")]);
    expect(parseInline("**open only")).toEqual([text("**open only")]);
    expect(parseInline("*a *")).toEqual([text("*a *")]);
    expect(parseInline("*a \\*")).toEqual([text("*a *")]);
    // A closer must follow text, so the first `*` after a space is skipped.
    expect(parseInline("*a *b*")).toEqual([{ t: "em", c: [text("a *b")] }]);
    expect(parseInline("``")).toEqual([text("``")]);
    expect(parseInline("trailing \\")).toEqual([text("trailing \\")]);
  });

  it("links: safe ones become links, others just their text", () => {
    expect(parseInline("See [our **terms**](/en/terms).")).toEqual([
      text("See "),
      { t: "link", href: "/en/terms", external: false, c: [text("our "), { t: "strong", c: [text("terms")] }] },
      text("."),
    ]);
    expect(parseInline("[x](https://example.com)")).toEqual([{ t: "link", href: "https://example.com/", external: true, c: [text("x")] }]);
    expect(parseInline("[click](javascript:alert(1))")).toEqual([text("click"), text(")")]);
    expect(parseInline("[no link] here")).toEqual([text("[no link] here")]);
  });

  it("raw HTML is only text; new lines are breaks", () => {
    expect(parseInline("<script>alert(1)</script>\nnext")).toEqual([text("<script>alert(1)</script>"), { t: "br" }, text("next")]);
  });
});

describe("parseMarkdown", () => {
  it("headings shift down one level (h2…h4), paragraphs keep line breaks", () => {
    expect(parseMarkdown("# Title\n## Sub ##\n#### Deep\n\nLine one\r\nline two\n\n\nNext")).toEqual([
      { t: "h", level: 2, c: [text("Title")] },
      { t: "h", level: 3, c: [text("Sub")] },
      { t: "h", level: 4, c: [text("Deep")] },
      { t: "p", c: [text("Line one"), { t: "br" }, text("line two")] },
      { t: "p", c: [text("Next")] },
    ]);
    expect(parseMarkdown("#nospace")).toEqual([{ t: "p", c: [text("#nospace")] }]);
  });

  it("lists, with indented continuation lines and a start number", () => {
    expect(parseMarkdown("- one\n  more\n* two\nafter")).toEqual([
      { t: "ul", items: [[text("one"), { t: "br" }, text("more")], [text("two")]] },
      { t: "p", c: [text("after")] },
    ]);
    expect(parseMarkdown("3. three\n4) four")).toEqual([{ t: "ol", start: 3, items: [[text("three")], [text("four")]] }]);
  });

  it("a paragraph ends where a list or heading starts", () => {
    expect(parseMarkdown("Intro\n- item\nText\n# Head")).toEqual([
      { t: "p", c: [text("Intro")] },
      { t: "ul", items: [[text("item")]] },
      { t: "p", c: [text("Text")] },
      { t: "h", level: 2, c: [text("Head")] },
    ]);
  });

  it("quotes hold blocks, up to three levels deep", () => {
    expect(parseMarkdown("> **Note**\n> - a\n\n>>> > deep")).toEqual([
      { t: "quote", c: [{ t: "p", c: [{ t: "strong", c: [text("Note")] }] }, { t: "ul", items: [[text("a")]] }] },
      { t: "quote", c: [{ t: "quote", c: [{ t: "quote", c: [{ t: "p", c: [text("> deep")] }] }] }] },
    ]);
    expect(parseMarkdown(">>>> x\n> y")).toEqual([{ t: "quote", c: [{ t: "quote", c: [{ t: "quote", c: [{ t: "p", c: [text("> x")] }] }] }, { t: "p", c: [text("y")] }] }]);
  });

  it("empty text has no blocks", () => {
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown(" \n \n")).toEqual([]);
  });
});
