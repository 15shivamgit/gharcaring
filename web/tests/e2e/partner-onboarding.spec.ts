import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, pickPartnerLanguage, queryDb, unusedTestNumber } from "./helpers";

const photo = async (page: Page, name: string) => ({ name, mimeType: "image/png", buffer: await testPhoto(page) });

/*
 * P3-T02: a new technician fills registration steps 1 (selfie, name, experience, languages)
 * and 2 (skills, city, radius). Each step is saved, so leaving and coming back resumes at the
 * first step with something missing.
 * P3-T03: step 3 (ID kind + photos), step 4 (payout, optional), review & submit, and the
 * uploaded files stay private.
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

/** Opening the partner app with a draft application resumes registration (P3-T04 routing). */
async function continueRegistration(page: Page) {
  await page.goto("/en/partner");
}

test("registration steps 1–2 save as you go; leaving and returning resumes at the right step", async ({ page }) => {
  test.slow();
  const phone = await unusedTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "Suresh Paswan");
  await pickPartnerLanguage(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "App navigation" })).toHaveCount(0); // no bottom nav in the wizard
  await expect(page.getByLabel("Full name (as on your ID)")).toHaveValue("Suresh Paswan");
  await expect(page.getByRole("button", { name: "Hindi", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Nothing is saved while something is missing.
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Please complete: Years of experience, Your selfie")).toBeVisible();
  await expect(page).toHaveURL(/\/personal$/);

  await expect(page.getByRole("button", { name: "Take selfie" })).toBeEnabled();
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
  await loginWithTestOtp(page, await unusedTestNumber());
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "रमेश कुमार");
  await pickPartnerLanguage(page, "hi");
  await page.goto("/hi/partner/onboarding");
  await expect(page).toHaveURL(/\/hi\/partner\/onboarding\/personal$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("आपके बारे में");
  await expect(page.getByText("स्टेप 1 / 4")).toBeVisible();
  await expect(page.getByRole("button", { name: "सेव करें और आगे बढ़ें" })).toBeVisible();
});

/** Steps 1–2 the quick way, ending on the documents step. Returns the mechanic id. */
async function throughSteps1and2(page: Page, phone: string): Promise<string> {
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "Suresh Paswan");
  await pickPartnerLanguage(page);
  await page.goto("/en/partner/onboarding");
  await expect(page).toHaveURL(/\/personal$/); // the redirect finishes before the test photo is drawn
  await expect(page.getByRole("button", { name: "Take selfie" })).toBeEnabled(); // hydrated: a file picked earlier would be lost
  await page.getByTestId("selfie-input").setInputFiles(await photo(page, "me.png"));
  await expect(page.getByTestId("selfie-preview")).toBeVisible();
  await page.getByRole("button", { name: "More years" }).click();
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/skills$/);
  await page.getByRole("button", { name: /AC Repair/ }).click();
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  return row!.id;
}

const idDocs = (mechanicId: string) =>
  queryDb<{ doc_type: string; file_id: string; path: string }>(
    "SELECT d.doc_type, d.file_id, f.path FROM mechanic_documents d JOIN files f ON f.id = d.file_id WHERE d.mechanic_id = ? AND d.doc_type <> 'selfie' ORDER BY d.doc_type",
    [mechanicId],
  );

test("documents, payout and submit; switching ID removes its photos; files stay private", async ({ page, browser, request }) => {
  test.slow();
  const phone = await unusedTestNumber();
  const id = await throughSteps1and2(page, phone);
  await expect(page.getByText("Step 3 of 4")).toBeVisible();

  // An ID kind comes first; masked Aadhaar shows the warning and how to get one.
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Please complete: Which ID you have")).toBeVisible();
  await page.getByRole("radio", { name: /^Masked Aadhaar/ }).check();
  await expect(page.getByTestId("aadhaar-warning")).toContainText("Do not upload your full Aadhaar");
  await page.getByText("How to download masked Aadhaar").click();
  await expect(page.getByRole("link", { name: /Open the UIDAI website/ })).toHaveAttribute("href", "https://myaadhaar.uidai.gov.in/");
  await page.getByRole("radio", { name: /^Voter ID/ }).check(); // no photos yet → no question
  await expect(page.getByTestId("aadhaar-warning")).toHaveCount(0);

  // Each photo uploads on its own with a status; camera or gallery.
  await page.getByTestId("doc-id_front-camera").setInputFiles(await photo(page, "front.png"));
  await expect(page.getByTestId("doc-id_front-status")).toHaveText("Uploaded");
  await expect(page.getByTestId("doc-id_front-preview")).toBeVisible();
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Please complete: Back photo of your ID")).toBeVisible();
  await page.getByTestId("doc-id_back-gallery").setInputFiles(await photo(page, "back.png"));
  await expect(page.getByTestId("doc-id_back-status")).toHaveText("Uploaded");
  await page.getByTestId("doc-certificate-gallery").setInputFiles(await photo(page, "iti.png"));
  await expect(page.getByTestId("doc-certificate-status")).toHaveText("Uploaded");
  expect((await idDocs(id)).map((d) => d.doc_type)).toEqual(["id_front", "id_back", "certificate"]);
  await page.getByRole("button", { name: "Remove: Skill certificate (optional)" }).click();
  await expect(page.getByTestId("doc-certificate-status")).toHaveText("Not added yet");

  // Switching to PAN asks first, then removes the Voter ID photos; PAN has no back side.
  await page.getByRole("radio", { name: /^PAN card/ }).click(); // stays unchecked until confirmed
  const ask = page.getByRole("group", { name: /Switch to PAN card\?/ });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("radio", { name: /^Voter ID/ })).toBeChecked();
  await page.getByRole("radio", { name: /^PAN card/ }).click(); // stays unchecked until confirmed
  await page.getByRole("button", { name: "Yes, switch" }).click();
  await expect(page.getByText("ID photos removed. Please add photos of your PAN card.")).toBeVisible();
  await expect(page.getByTestId("doc-id_back")).toHaveCount(0);
  await expect(page.getByTestId("doc-id_front-status")).toHaveText("Not added yet");
  await expect.poll(() => idDocs(id)).toEqual([]); // the switch shows at once; the save follows
  await page.getByTestId("doc-id_front-camera").setInputFiles(await photo(page, "pan.png"));
  await expect(page.getByTestId("doc-id_front-status")).toHaveText("Uploaded");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/payout$/);
  await expect(page.getByText("Step 4 of 4")).toBeVisible();

  // The PAN photo is private: under the mechanic's folder, readable by them, 404 for anyone else.
  const [pan] = await idDocs(id);
  expect(pan!.path.startsWith(`mechanic-docs/${id}/`)).toBe(true);
  expect((await page.request.get(`/api/files/${pan!.file_id}`)).status()).toBe(200);
  expect((await request.get(`/api/files/${pan!.file_id}`)).status()).toBe(404);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  await loginWithTestOtp(other, await unusedTestNumber());
  expect((await other.request.get(`/api/files/${pan!.file_id}`)).status()).toBe(404);
  await otherContext.close();

  // Nothing missing and no payout yet → continuing lands on payout.
  await continueRegistration(page);
  await expect(page).toHaveURL(/\/payout$/);

  // Payout: formats are checked; a bank account keeps only its last 4 digits.
  await page.getByRole("textbox", { name: "UPI ID" }).fill("ramesh");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("Enter a UPI ID like name@bank.")).toBeVisible();
  await page.getByRole("radio", { name: "Bank account" }).check();
  await page.getByLabel("Account holder name").fill("Suresh Paswan");
  await page.getByLabel("Account number", { exact: true }).fill("1234 5678 9012");
  await page.getByLabel("Account number again").fill("123456789013");
  await page.getByLabel("IFSC code").fill("sbin0001234");
  await expect(page.getByLabel("IFSC code")).toHaveValue("SBIN0001234");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page.getByText("The two account numbers don't match.")).toBeVisible();
  await page.getByLabel("Account number again").fill("123456789012");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/review$/);
  const payout = () =>
    queryDb<{ upi_id: string | null; bank_account_number_last4: string | null; bank_ifsc: string | null }>(
      "SELECT upi_id, bank_account_number_last4, bank_ifsc FROM mechanics WHERE id = ?",
      [id],
    );
  expect((await payout())[0]).toEqual({ upi_id: null, bank_account_number_last4: "9012", bank_ifsc: "SBIN0001234" });

  // Review: everything entered, with edit links. Switch the payout to UPI from there.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check & submit");
  await expect(page.getByRole("region", { name: "Skills & area" })).toContainText("AC Repair");
  await expect(page.getByRole("region", { name: "Documents" })).toContainText("PAN card");
  await expect(page.getByRole("region", { name: "Payout" })).toContainText("Account •••• 9012 · SBIN0001234");
  await continueRegistration(page);
  await expect(page).toHaveURL(/\/review$/);
  await page.getByRole("link", { name: "Edit Payout" }).click();
  await expect(page.getByTestId("bank-saved")).toContainText("•••• 9012");
  await page.getByRole("radio", { name: "UPI ID" }).check();
  await page.getByRole("textbox", { name: "UPI ID" }).fill("ramesh.k@okaxis");
  await page.getByRole("button", { name: "Save & continue" }).click();
  await expect(page).toHaveURL(/\/review$/);
  await expect(page.getByRole("region", { name: "Payout" })).toContainText("UPI: ramesh.k@okaxis");
  expect((await payout())[0]).toEqual({ upi_id: "ramesh.k@okaxis", bank_account_number_last4: null, bank_ifsc: null });

  // Submit → under review: the status screen; the wizard is closed now.
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/status$/);
  await expect(page.getByTestId("status-pending")).toBeVisible();
  const [status] = await queryDb<{ status: string }>("SELECT status FROM mechanics WHERE id = ?", [id]);
  expect(status!.status).toBe("pending_review");
  await page.goto("/en/partner/onboarding/documents");
  await expect(page).toHaveURL(/\/en\/partner\/status$/);
});
