import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T02: a new technician fills registration steps 1 (selfie, name, experience, languages)
 * and 2 (skills, city, radius). Each step is saved, so leaving and coming back resumes at the
 * first step with something missing.
 */

async function testPhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#c8a27a";
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "#3b2a1a";
    ctx.beginPath();
    ctx.arc(450, 500, 220, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1]!, "base64");
}

async function continueRegistration(page: Page) {
  await page.goto("/en/partner");
  await page.getByRole("link", { name: "Continue registration" }).click();
}

test("registration steps 1–2 save as you go; leaving and returning resumes at the right step", async ({ page }) => {
  test.slow();
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "Suresh Paswan");
  await expect(page).toHaveURL(/\/en\/partner$/);
  await expect(page.getByTestId("registration-cta")).toBeVisible();

  await continueRegistration(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "App navigation" })).toHaveCount(0); // no bottom nav in the wizard
  await expect(page.getByLabel("Full name (as on your ID)")).toHaveValue("Suresh Paswan");
  await expect(page.getByRole("button", { name: "Hindi", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Nothing is saved while something is missing.
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Please complete: Years of experience, Your selfie")).toBeVisible();
  await expect(page).toHaveURL(/\/personal$/);

  await page.getByTestId("selfie-input").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: await testPhoto(page) });
  await expect(page.getByTestId("selfie-preview")).toBeVisible();
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "More years" }).click();
  await expect(page.getByTestId("experience-value")).toHaveText("5 years");
  await page.getByRole("button", { name: "Maithili", exact: true }).click();
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/skills$/);

  const [row] = await queryDb<{ id: string; experience_years: number; languages: string | string[]; status: string; avatar_file_id: string | null }>(
    "SELECT m.id, m.experience_years, m.languages, m.status, p.avatar_file_id FROM mechanics m JOIN profiles p ON p.id = m.id WHERE p.phone = ?",
    [`+91${phone}`],
  );
  const langs = typeof row!.languages === "string" ? JSON.parse(row!.languages) : row!.languages;
  expect(row).toMatchObject({ experience_years: 5, status: "draft" });
  expect(langs).toEqual(["hi", "mai"]);
  expect(row!.avatar_file_id).toBeTruthy(); // the selfie is also the profile photo
  const docs = await queryDb<{ doc_type: string; path: string; kind: string }>(
    "SELECT d.doc_type, f.path, f.kind FROM mechanic_documents d JOIN files f ON f.id = d.file_id WHERE d.mechanic_id = ?",
    [row!.id],
  );
  expect(docs).toHaveLength(1);
  expect(docs[0]).toMatchObject({ doc_type: "selfie", kind: "mechanic_doc" });
  expect(docs[0]!.path.startsWith(`mechanic-docs/${row!.id}/`)).toBe(true);

  // Leave mid-way and come back: step 2 is where it continues.
  await continueRegistration(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/skills$/);
  await expect(page.getByText("Step 2 of 4")).toBeVisible();

  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Please complete: At least one appliance")).toBeVisible(); // the only live city is preselected
  await page.getByRole("button", { name: /AC Repair/ }).click();
  await page.getByRole("button", { name: /Fridge Repair/ }).click();
  await expect(page.getByRole("button", { name: /AC Repair/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Your base city").selectOption("Begusarai");
  await page.getByLabel("How far can you travel for a job?").fill("12");
  await expect(page.getByTestId("radius-value")).toHaveText("12 km");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/documents$/);
  await expect(page.getByText("Step 3 of 4")).toBeVisible();

  const [area] = await queryDb<{ base_city: string; service_radius_km: number; skills: number }>(
    "SELECT m.base_city, m.service_radius_km, (SELECT COUNT(*) FROM mechanic_skills s WHERE s.mechanic_id = m.id) AS skills FROM mechanics m WHERE m.id = ?",
    [row!.id],
  );
  expect(area).toMatchObject({ base_city: "Begusarai", service_radius_km: 12, skills: 2 });

  // Steps 1–2 done: continuing lands on documents; going back shows what was saved.
  await continueRegistration(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/documents$/);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/skills$/);
  await expect(page.getByRole("button", { name: /Fridge Repair/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Your base city")).toHaveValue("Begusarai");
  await expect(page.getByTestId("radius-value")).toHaveText("12 km");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/personal$/);
  await expect(page.getByTestId("selfie-preview")).toBeVisible(); // the saved selfie, read back through /api/files
  await expect(page.getByTestId("experience-value")).toHaveText("5 years");
});

test("Hindi wizard copy", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "one language check is enough");
  await loginWithTestOtp(page, randomTestNumber());
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "रमेश कुमार");
  await page.goto("/hi/partner/onboarding");
  await expect(page).toHaveURL(/\/hi\/partner\/onboarding\/personal$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("आपके बारे में");
  await expect(page.getByText("स्टेप 1 / 4")).toBeVisible();
  await expect(page.getByRole("button", { name: "सेव करें और आगे बढ़ें" })).toBeVisible();
});
