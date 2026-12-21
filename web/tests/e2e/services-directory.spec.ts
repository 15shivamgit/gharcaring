import { expect, test } from "@playwright/test";

// P8-T17 (08 §1.1 `/services`, ADR-039): the all-services page — search, city picker, booking
// summary — and the plumber / electrician / carpenter services from the seed.

test.describe("all services (P8-T17)", () => {
  test("lists the new services; search, Book and the city picker drive the summary", async ({ page }) => {
    await page.goto("/en/services");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("What needs fixing?");
    const list = page.getByTestId("services-list");
    for (const name of ["AC Repair", "Plumber", "Electrician", "Carpenter"]) await expect(list.getByRole("link", { name, exact: true })).toBeVisible();

    const summary = page.getByTestId("booking-summary");
    const searchBox = page.getByRole("searchbox", { name: "Search services" });
    await searchBox.fill("leaking tap");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await list.getByRole("button", { name: "Book Plumber" }).click();
    await expect(summary.getByRole("heading", { name: "Plumber" })).toBeVisible();
    await expect(summary.getByRole("link", { name: "Continue with Plumber" })).toHaveAttribute("href", "/en/app/book/plumber");

    await page.getByTestId("services-city").selectOption("patna");
    await expect(summary.getByText("We don't serve Patna yet", { exact: false })).toBeVisible();
    await expect(summary.getByRole("link", { name: "Continue with Plumber" })).toHaveAttribute("href", "/en/patna/plumber");

    await searchBox.fill("chimney");
    await expect(page.getByRole("status").filter({ hasText: "No service matches" })).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(list.getByRole("listitem").first()).toBeVisible();
  });

  test("Hindi: an English word finds the Hindi card; the new service pages open", async ({ page }) => {
    await page.goto("/hi/services");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("क्या ठीक करवाना है?");
    await page.getByRole("searchbox", { name: "सेवा खोजें" }).fill("electrician");
    const list = page.getByTestId("services-list");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await list.getByRole("link", { name: "इलेक्ट्रीशियन" }).click();
    await expect(page).toHaveURL(/\/hi\/services\/electrician$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("इलेक्ट्रीशियन");
  });

  test("the header's Book button leads here; fits phone, tablet and desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/en");
    await page.getByRole("banner").getByRole("link", { name: "Book a service" }).click();
    await expect(page).toHaveURL(/\/en\/services$/);
    for (const width of [360, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/en/services");
      await expect(page.getByTestId("booking-summary")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(0);
      // The header row needs room to spare: Linux fonts are a little wider than Windows ones.
      const spare = await page.evaluate(() => {
        const row = document.querySelector("header > div") as HTMLElement;
        const cs = getComputedStyle(row);
        const visible = [...row.children].filter((c) => (c as HTMLElement).offsetWidth > 0);
        const used = visible.reduce((sum, c) => sum + c.getBoundingClientRect().width, 0) + parseFloat(cs.columnGap) * (visible.length - 1);
        return row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - used;
      });
      expect(spare, `header room at ${width}px`).toBeGreaterThanOrEqual(8);
    }
  });
});
