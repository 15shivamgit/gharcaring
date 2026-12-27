import { expect, it } from "vitest";
import { inPrecache, precacheUrl } from "./precache";

it("writes a route's brackets as the browser asks for them, and leaves the rest alone", () => {
  expect(precacheUrl(".next/static/chunks/app/[locale]/(marketing)/[slug]/page-1a.js")).toBe(".next/static/chunks/app/%5Blocale%5D/(marketing)/%5Bslug%5D/page-1a.js");
  expect(precacheUrl("/en/offline")).toBe("/en/offline");
});

it("leaves out only the admin console's page files", () => {
  expect(inPrecache(".next/static/chunks/app/[locale]/admin/audit/page-1a.js")).toBe(false);
  expect(inPrecache(".next/static/chunks/app/[locale]/offline/page-1a.js")).toBe(true);
  expect(inPrecache(".next/static/chunks/4142-1a.js")).toBe(true);
  expect(inPrecache("/en/offline")).toBe(true);
});
