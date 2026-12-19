import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, loginWithTestOtp, photo, queryDb, randomTestNumber, seedBooking, staffMember } from "./helpers";

/*
 * AC-T17 (09 §6.8) "done when": a field agent completes partner onboarding on a 360 px phone without
 * sideways scrolling; the dashboard, bookings list and dispatch queue fit too (wide tables scroll
 * inside their own box).
 */

test.skip(({ isMobile }) => !isMobile, "a 360 px phone");
test.use({ viewport: { width: 360, height: 760 } });

test("a field agent registers a technician on a 360 px phone without sideways scrolling", async ({ page }) => {
  test.setTimeout(240_000);
  const phone = randomTestNumber();
  const name = "Sunil Mahto";
  await loginWithTestOtp(page, await staffMember("field_agent", ["Begusarai"], "Field Agent"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expectNoSidewaysScroll(page);

  await page.goto("/en/admin/partners");
  await expectNoSidewaysScroll(page);
  await page.getByRole("link", { name: "Onboard partner" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Onboard partner" })).toBeVisible();
  const start = page.getByRole("button", { name: "Start registration" });
  await expect(start).toBeEnabled(); // hydrated
  await start.click();
  await page.getByLabel("Technician's mobile number").fill(phone);
  await page.getByLabel("Technician's full name (as on their ID)").fill(name);
  await page.getByLabel("The technician agreed").check();
  await expectNoSidewaysScroll(page);
  await start.click();
  await expect(page).toHaveURL(/\/en\/admin\/partners\/new\/[0-9a-f-]{36}\/personal$/);
  const id = page.url().match(/new\/([0-9a-f-]{36})\//)![1]!;

  // Step 1: photo, experience.
  await expect(page.getByRole("button", { name: "Take selfie" })).toBeEnabled();
  await expectNoSidewaysScroll(page);
  await page.getByTestId("selfie-input").setInputFiles(await photo(page, "sunil.png"));
  await expect(page.getByTestId("selfie-preview")).toBeVisible();
  await page.getByRole("button", { name: "More years" }).click();
  await page.getByRole("button", { name: "Save & continue" }).click();

  // Step 2: skills.
  await expect(page).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/skills$`));
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: /AC Repair/ }).click();
  await page.getByRole("button", { name: "Save & continue" }).click();

  // Step 3: ID photos.
  await expect(page).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/documents$`));
  await expectNoSidewaysScroll(page);
  await page.getByRole("radio", { name: /^Voter ID/ }).check();
  await page.getByTestId("doc-id_front-camera").setInputFiles(await photo(page, "front.png"));
  await expect(page.getByTestId("doc-id_front-status")).toHaveText("Uploaded");
  await page.getByTestId("doc-id_back-camera").setInputFiles(await photo(page, "back.png"));
  await expect(page.getByTestId("doc-id_back-status")).toHaveText("Uploaded");
  await page.getByRole("button", { name: "Save & continue" }).click();

  // Step 4: UPI.
  await expect(page).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/payout$`));
  await expectNoSidewaysScroll(page);
  await page.getByRole("textbox", { name: "UPI ID" }).fill("sunil.m@okaxis");
  await page.getByRole("button", { name: "Save & continue" }).click();

  // Review and submit; the partner page.
  await expect(page).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/review$`));
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(new RegExp(`/en/admin/partners/${id}\\?onboarded=1$`));
  await expect(page.getByTestId("partner-status")).toHaveText("Waiting for review");
  await expectNoSidewaysScroll(page);
  const [row] = await queryDb<{ status: string }>("SELECT status FROM mechanics WHERE id = ?", [id]);
  expect(row?.status).toBe("pending_review");
});

test("an ops manager's dashboard, bookings and dispatch queue fit a 360 px phone", async ({ page, browser }) => {
  test.slow();
  const { id } = await seedBooking(browser);
  await loginWithTestOtp(page, await staffMember("ops_manager", ["Begusarai"], "City Head"));
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expectNoSidewaysScroll(page);
  await page.goto("/en/admin/bookings");
  await expect(page.getByTestId("admin-bookings")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.goto(`/en/admin/bookings/${id}`);
  await expectNoSidewaysScroll(page);
  await page.goto("/en/admin/dispatch");
  await expectNoSidewaysScroll(page);
});
