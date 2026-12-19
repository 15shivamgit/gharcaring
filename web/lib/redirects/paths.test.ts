import { describe, expect, it } from "vitest";
import type { MenuContent, MenuItem } from "@/lib/cms/menus";
import {
  addRedirect,
  cloneMap,
  diffRedirects,
  IMPORT_MAX_ROWS,
  isRedirectStatus,
  MAX_HOPS,
  normalizePath,
  parseRedirectCsv,
  renameServiceInMenu,
  servicePaths,
  serviceSlugRedirects,
  stripLocale,
  type RedirectMap,
} from "./paths";

// AC-T21 (09 §7.11): path rules, one-hop chains, loops, slug moves, menus and the CSV import.

const map = (rows: [string, string, (301 | 302)?][]): RedirectMap => new Map(rows.map(([from, to, status]) => [from, { to, status: status ?? 301 }]));
const plain = (m: RedirectMap) => Object.fromEntries([...m].map(([from, r]) => [from, `${r.to} ${r.status}`]));

describe("paths", () => {
  it("strips the locale", () => {
    expect(stripLocale("/en/services/x")).toEqual({ locale: "en", path: "/services/x" });
    expect(stripLocale("/hi")).toEqual({ locale: "hi", path: "/" });
    expect(stripLocale("/english")).toEqual({ locale: null, path: "/english" });
    expect(stripLocale("/services/x")).toEqual({ locale: null, path: "/services/x" });
  });

  it("normalises a typed path or refuses it", () => {
    expect(normalizePath("  /en/services/ac-repair/ ")).toBe("/services/ac-repair");
    expect(normalizePath("/hi")).toBe("/");
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/old%E0%A4%85")).toBe("/old%E0%A4%85");
    for (const bad of ["services/x", "//evil.com", "/a//b", "/a?b=1", "/a#b", "/a b", "/a,b", "https://x.in/a", "/admin", "/en/admin/x", "/api/x", "/_next/x", `/${"a".repeat(255)}`]) {
      expect(normalizePath(bad), bad).toBeNull();
    }
    expect(normalizePath(`/${"a".repeat(254)}`)).toHaveLength(255);
    expect(normalizePath("/administrator")).toBe("/administrator");
  });

  it("knows the statuses", () => {
    expect(isRedirectStatus(301)).toBe(true);
    expect(isRedirectStatus(302)).toBe(true);
    expect(isRedirectStatus(307)).toBe(false);
    expect(isRedirectStatus("301")).toBe(false);
  });
});

describe("addRedirect", () => {
  it("adds, follows the target's own redirect and repoints those leading here", () => {
    const m = map([
      ["/b", "/c"],
      ["/x", "/a", 302],
    ]);
    expect(addRedirect(m, "/a", "/b", 301)).toBeNull();
    expect(plain(m)).toEqual({ "/b": "/c 301", "/x": "/c 302", "/a": "/c 301" });
  });

  it("replaces an existing one", () => {
    const m = map([["/a", "/b"]]);
    expect(addRedirect(m, "/a", "/d", 302)).toBeNull();
    expect(plain(m)).toEqual({ "/a": "/d 302" });
  });

  it("refuses a loop and leaves the map as it was", () => {
    const m = map([["/b", "/a"]]);
    expect(addRedirect(m, "/a", "/b", 301)).toBe("loop");
    expect(addRedirect(m, "/a", "/a", 301)).toBe("loop");
    expect(plain(m)).toEqual({ "/b": "/a 301" });
  });

  it("treats a chain longer than the limit as a loop", () => {
    // Only possible with rows written outside this module.
    const m: RedirectMap = new Map();
    for (let i = 0; i <= MAX_HOPS + 1; i++) m.set(`/p${i}`, { to: `/p${i + 1}`, status: 301 });
    expect(addRedirect(m, "/start", "/p0", 301)).toBe("loop");
    expect(m.has("/start")).toBe(false);
  });

  it("diffs two maps; clones are independent", () => {
    const before = map([
      ["/a", "/b"],
      ["/c", "/d"],
      ["/e", "/f"],
      ["/g", "/h"],
    ]);
    const after = cloneMap(before);
    after.get("/a")!.to = "/z";
    after.get("/e")!.status = 302;
    after.delete("/c");
    after.set("/n", { to: "/m", status: 301 });
    expect(before.get("/a")!.to).toBe("/b");
    expect(diffRedirects(before, after)).toEqual({
      inserts: [{ from: "/n", to: "/m", status: 301 }],
      updates: [
        { from: "/a", to: "/z", status: 301 },
        { from: "/e", to: "/f", status: 302 },
      ],
      deletes: ["/c"],
    });
  });
});

describe("service slugs", () => {
  it("lists every address of a service and pairs them", () => {
    expect(servicePaths("ac-repair")).toEqual(expect.arrayContaining(["/services/ac-repair", "/app/book/ac-repair", "/begusarai/ac-repair", "/patna/ac-repair"]));
    const pairs = serviceSlugRedirects("ac-repair", "ac-service");
    expect(pairs).toHaveLength(servicePaths("x").length);
    expect(pairs[0]).toEqual({ from: "/services/ac-repair", to: "/services/ac-service" });
    expect(pairs).toContainEqual({ from: "/begusarai/ac-repair", to: "/begusarai/ac-service" });
  });

  it("moves menu items with the service", () => {
    const item = (id: string, type: MenuItem["type"], target: string, children?: MenuItem[]): MenuItem => ({ id, type, target, labelEn: "x", labelHi: "x", visible: true, newTab: false, badge: false, ...(children ? { children } : {}) });
    const content: MenuContent = {
      titleEn: "",
      titleHi: "",
      items: [
        item("s", "service", "ac-repair"),
        item("o", "service", "fridge-repair"),
        item("u", "url", "/services/ac-repair?from=menu#top", [item("c", "url", "/patna/ac-repair/"), item("k", "url", "/track/ac-repair")]),
        item("v", "url", "/services/ac-repair-pro"),
        item("p", "page", "ac-repair"),
        item("w", "url", "https://example.com/services/ac-repair"),
      ],
    };
    const { content: next, changed } = renameServiceInMenu(content, "ac-repair", "ac-service");
    expect(changed).toBe(true);
    expect(next.items.map((i) => i.target)).toEqual(["ac-service", "fridge-repair", "/services/ac-service?from=menu#top", "/services/ac-repair-pro", "ac-repair", "https://example.com/services/ac-repair"]);
    expect(next.items[2]!.children!.map((i) => i.target)).toEqual(["/patna/ac-service", "/track/ac-repair"]);
    expect(content.items[0]!.target).toBe("ac-repair");
    expect(renameServiceInMenu(content, "washing-machine", "washer").changed).toBe(false);
  });
});

describe("parseRedirectCsv", () => {
  it("reads rows, skips the header and blank lines, reports bad lines", () => {
    const text = ["\uFEFFfrom,to,status", "/old,/services/ac-repair", "", '"/en/promo/",  "/offers" , 302', "/a,/b,307", "/only-one", "/a,/b,301,x", "/admin/x,/b", "/c,nope", "/same,/en/same", "/,/b"].join("\r\n");
    expect(parseRedirectCsv(text)).toEqual({
      rows: [
        { line: 2, from: "/old", to: "/services/ac-repair", status: 301 },
        { line: 4, from: "/promo", to: "/offers", status: 302 },
      ],
      problems: [
        { line: 5, reason: "status" },
        { line: 6, reason: "columns" },
        { line: 7, reason: "columns" },
        { line: 8, reason: "from" },
        { line: 9, reason: "to" },
        { line: 10, reason: "same" },
        { line: 11, reason: "from" },
      ],
    });
    expect(parseRedirectCsv("/x,/y")).toEqual({ rows: [{ line: 1, from: "/x", to: "/y", status: 301 }], problems: [] });
  });

  it("refuses more than the limit", () => {
    const lines = Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `/a${i},/b`);
    expect(parseRedirectCsv(["from,to", ...lines].join("\n"))!.rows).toHaveLength(IMPORT_MAX_ROWS);
    expect(parseRedirectCsv([...lines, "/z,/b"].join("\n"))).toBeNull();
  });
});
