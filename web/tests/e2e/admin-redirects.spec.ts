import { expect, test, type Page } from "@playwright/test";
import { loginWithTestOtp, queryDb } from "./helpers";

/*
 * AC-T21 (09 §7.11): renaming /services/ac-repair → /services/ac-service keeps the old address
 * working with a 301 (with or without the language, city pages too) and its hit count goes up;
 * manual redirects and the CSV import on Website → Redirects; renaming back makes the old address
 * live again. Runs in its own project (the "redirects" project, after the promos run): every
 * AC Repair link on the site moves while it runs.
 */

const DEMO_ADMIN = "9999900001";
const OLD = "ac-repair";
const NEW = "ac-service";

async function rename(page: Page, id: string, slug: string) {
  await page.goto(`/en/admin/services/${id}`);
  await page.getByLabel("Web address").fill(slug);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
}

async function moved(page: Page, path: string): Promise<{ status: number; location: string }> {
  const response = await page.request.get(path, { maxRedirects: 0 });
  return { status: response.status(), location: response.headers()["location"]?.replace(/^https?:\/\/[^/]+/, "") ?? "" };
}

test("a service's new web address: the old one redirects (301) and counts its visits; renaming back undoes it", async ({ page }) => {
  test.slow();
  const [service] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = ?", [OLD]);
  const cleanup = () => queryDb("DELETE FROM redirects WHERE from_path LIKE ? OR from_path LIKE ? OR from_path LIKE '/e2e-t21-%'", [`%/${OLD}`, `%/${NEW}`]);
  await cleanup();

  try {
    await loginWithTestOtp(page, DEMO_ADMIN);
    await rename(page, service!.id, NEW);

    // Old addresses → new ones, one hop; the query string stays.
    expect(await moved(page, `/en/services/${OLD}?ref=whatsapp`)).toEqual({ status: 301, location: `/en/services/${NEW}?ref=whatsapp` });
    expect(await moved(page, `/hi/patna/${OLD}`)).toEqual({ status: 301, location: `/hi/patna/${NEW}` });
    expect((await moved(page, `/services/${OLD}`)).location).toMatch(new RegExp(`^/(en|hi)/services/${NEW}$`));
    await page.goto(`/en/services/${OLD}`);
    await expect(page).toHaveURL(new RegExp(`/en/services/${NEW}$`));
    await expect(page.getByRole("heading", { level: 1, name: /AC Repair/ })).toBeVisible();

    // Hits are written in batches (at most every 10 s).
    await expect
      .poll(async () => (await queryDb<{ hits: number }>("SELECT hits FROM redirects WHERE from_path = ?", [`/services/${OLD}`]))[0]?.hits ?? 0, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(3);

    // Website → Redirects lists them with their visits.
    await page.goto("/en/admin/website/redirects");
    await expect(page.getByRole("heading", { level: 1, name: "Redirects" })).toBeVisible();
    const row = page.locator(`[data-testid="redirect-row"][data-from="/services/${OLD}"]`);
    await expect(row).toContainText(`/services/${NEW}`);
    await expect(row).toContainText("Automatic (web address changed)");
    await expect(row.getByTestId("redirect-hits")).not.toHaveText("0 visits");

    // A manual one (302), then deleted.
    await page.getByLabel("Old address").fill("/en/e2e-t21-offer/");
    await page.getByLabel("New address").fill(`/services/${NEW}`);
    await page.getByRole("combobox", { name: "Type" }).selectOption("302");
    await page.getByRole("button", { name: "Add redirect" }).click();
    await expect(page.getByText("Redirect added.")).toBeVisible();
    await expect(page.locator('[data-from="/e2e-t21-offer"]')).toContainText("302");
    expect(await moved(page, "/en/e2e-t21-offer")).toEqual({ status: 302, location: `/en/services/${NEW}` });
    // A loop is refused.
    await page.getByLabel("Old address").fill(`/services/${NEW}`);
    await page.getByLabel("New address").fill("/e2e-t21-offer");
    await page.getByRole("button", { name: "Add redirect" }).click();
    await expect(page.getByText("This would make the page redirect back to itself.")).toBeVisible();
    await page.getByRole("button", { name: "Delete redirect from /e2e-t21-offer" }).click();
    await page.getByRole("button", { name: "Yes, delete" }).click();
    await expect(page.getByText("Redirect deleted.")).toBeVisible();
    await expect(page.locator('[data-from="/e2e-t21-offer"]')).toHaveCount(0);
    expect((await moved(page, "/en/e2e-t21-offer")).status).toBe(404);

    // CSV: one added, the line that would loop is listed.
    await page.getByLabel("Or paste lines").fill("from,to,status\n/e2e-t21-a,/e2e-t21-b\n/e2e-t21-b,/e2e-t21-a\n/admin,/e2e-t21-b");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    const result = page.getByTestId("redirect-import-result");
    await expect(result).toContainText("Added 1, updated 0.");
    await expect(result).toContainText("Line 3: it would redirect back to itself");
    await expect(result).toContainText("Line 4: the old address isn't a path on this site");
    await expect(page.locator('[data-from="/e2e-t21-a"]')).toBeVisible();

    // Renamed back: the old address is live again, the new one redirects to it.
    await rename(page, service!.id, OLD);
    expect(await moved(page, `/en/services/${NEW}`)).toEqual({ status: 301, location: `/en/services/${OLD}` });
    const live = await page.request.get(`/en/services/${OLD}`, { maxRedirects: 0 });
    expect(live.status()).toBe(200);
  } finally {
    const [now] = await queryDb<{ slug: string }>("SELECT slug FROM service_categories WHERE id = ?", [service!.id]);
    if (now?.slug !== OLD) {
      // The test stopped half-way: put the address back (the page cache catches up within its revalidate time).
      await queryDb("UPDATE service_categories SET slug = ? WHERE id = ?", [OLD, service!.id]);
      await queryDb("UPDATE cms_blocks SET page = ? WHERE page = ?", [`service:${OLD}`, `service:${NEW}`]);
      for (const column of ["draft", "published"]) {
        await queryDb(`UPDATE cms_menus SET ${column} = CAST(REPLACE(CAST(${column} AS CHAR), ?, ?) AS JSON) WHERE ${column} IS NOT NULL`, [NEW, OLD]);
      }
    }
    await cleanup();
  }
});
