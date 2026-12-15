import { expect, test, type Page } from "@playwright/test";
import { PRIVACY_CONSENT, loginWithTestOtp, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T14 (FR-D-14): a field agent registers a technician on their phone during a visit — number,
 * name and the privacy notice read out, then the partner wizard's own steps for them — submits and
 * approves in the same visit. The technician then logs in with their own OTP, accepts the privacy
 * notice, picks a language and goes online. The whole visit has to fit in 10 minutes.
 */

const DEMO_ADMIN = "9999900001";

test.skip(({ isMobile }) => !isMobile, "field staff do this on a phone");

async function photo(page: Page, name: string) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#c8a27a";
    ctx.fillRect(0, 0, 900, 1200);
    ctx.fillStyle = "#3b2a1a";
    ctx.fillRect(200, 300, 500, 600);
    return canvas.toDataURL("image/png");
  });
  return { name, mimeType: "image/png", buffer: Buffer.from(dataUrl.split(",")[1]!, "base64") };
}

test("a field agent registers and approves a technician on a phone; the technician logs in with OTP and goes online", async ({ page: agent, browser }) => {
  test.setTimeout(240_000);
  const phone = randomTestNumber();
  const name = "Dinesh Paswan";

  await loginWithTestOtp(agent, DEMO_ADMIN);
  await expect(agent).toHaveURL(/\/en\/admin$/);
  const visitStarted = Date.now();
  await agent.goto("/en/admin/partners");
  await agent.getByRole("link", { name: "Onboard partner" }).click();
  await expect(agent.getByRole("heading", { level: 1, name: "Onboard partner" })).toBeVisible();

  // Start: number, name, the notice read out.
  const start = agent.getByRole("button", { name: "Start registration" });
  await expect(start).toBeEnabled(); // hydrated
  await start.click();
  await expect(agent.getByText("Enter the number and the name, and read the notice to them.")).toBeVisible();
  await agent.getByLabel("Technician's mobile number").fill(`${phone.slice(0, 5)} ${phone.slice(5)}`);
  await agent.getByLabel("Technician's full name (as on their ID)").fill(name);
  await agent.getByLabel("The technician agreed").check();
  await start.click();
  await expect(agent).toHaveURL(/\/en\/admin\/partners\/new\/[0-9a-f-]{36}\/personal$/);
  const id = agent.url().match(/new\/([0-9a-f-]{36})\//)![1]!;
  await expect(agent.getByTestId("assisted-banner")).toContainText(`Registering ${name} · +91${phone} for them`);

  // Step 1: the photo with the back camera, experience, languages.
  await expect(agent.getByText("Step 1 of 4")).toBeVisible();
  await expect(agent.getByLabel("Full name (as on your ID)")).toHaveValue(name);
  await expect(agent.getByTestId("selfie-input")).toHaveAttribute("capture", "environment");
  await expect(agent.getByRole("button", { name: "Take selfie" })).toBeEnabled(); // hydrated
  await agent.getByTestId("selfie-input").setInputFiles(await photo(agent, "dinesh.png"));
  await expect(agent.getByTestId("selfie-preview")).toBeVisible();
  for (let i = 0; i < 9; i++) await agent.getByRole("button", { name: "More years" }).click();
  await expect(agent.getByTestId("experience-value")).toHaveText("8 years");
  await agent.getByRole("button", { name: "Save & continue" }).click();

  // Step 2: skills and area.
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/skills$`));
  await agent.getByRole("button", { name: /AC Repair/ }).click();
  await agent.getByRole("button", { name: /Fridge Repair/ }).click();
  await agent.getByRole("button", { name: "Save & continue" }).click();

  // Step 3: the ID photos, taken with the camera.
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/documents$`));
  await agent.getByRole("radio", { name: /^Voter ID/ }).check();
  await agent.getByTestId("doc-id_front-camera").setInputFiles(await photo(agent, "front.png"));
  await expect(agent.getByTestId("doc-id_front-status")).toHaveText("Uploaded");
  await agent.getByTestId("doc-id_back-camera").setInputFiles(await photo(agent, "back.png"));
  await expect(agent.getByTestId("doc-id_back-status")).toHaveText("Uploaded");
  await agent.getByRole("button", { name: "Save & continue" }).click();

  // Step 4: UPI.
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/payout$`));
  await agent.getByRole("textbox", { name: "UPI ID" }).fill("dinesh.p@okaxis");
  await agent.getByRole("button", { name: "Save & continue" }).click();

  // Review and submit → the partner page, with what to tell them.
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/new/${id}/review$`));
  await expect(agent.getByRole("region", { name: "Skills & area" })).toContainText("AC Repair");
  await expect(agent.getByRole("region", { name: "Documents" })).toContainText("Voter ID");
  await expect(agent.getByRole("region", { name: "Payout" })).toContainText("UPI: dinesh.p@okaxis");
  await agent.getByRole("button", { name: "Submit application" }).click();
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/${id}\\?onboarded=1$`));
  const notice = agent.getByTestId("onboarded-notice");
  await expect(notice).toContainText("Application submitted");
  await expect(notice).toContainText(`Tell ${name}: open the GharCare Partner app and log in with +91${phone}.`);
  await expect(agent.getByTestId("partner-status")).toHaveText("Waiting for review");

  // Approve in the same visit.
  await notice.getByRole("link", { name: "Approve or reject" }).click();
  await agent.getByRole("button", { name: "Approve", exact: true }).click();
  await agent.getByRole("dialog", { name: "Approve this partner?" }).getByRole("button", { name: "Yes, approve" }).click();
  await expect(agent.getByTestId("partner-status")).toHaveText("Approved");
  expect(Date.now() - visitStarted).toBeLessThan(10 * 60_000);

  // The record: onboarded by this admin, consent read out by them, every step audited.
  const [staff] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${DEMO_ADMIN}`]);
  const [row] = await queryDb<{ status: string; onboarded_by: string; verbal_consent_by: string; consent_at: Date | null; role: string }>(
    "SELECT m.status, m.onboarded_by, p.verbal_consent_by, p.consent_at, p.role FROM mechanics m JOIN profiles p ON p.id = m.id WHERE m.id = ?",
    [id],
  );
  expect(row).toEqual({ status: "approved", onboarded_by: staff!.id, verbal_consent_by: staff!.id, consent_at: null, role: "mechanic" });
  const audit = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE target_id = ? ORDER BY id", [id]);
  expect(audit[0]!.action).toBe("mechanic.onboard");
  expect(audit.map((a) => a.action).slice(-2)).toEqual(["mechanic.assisted_submit", "mechanic.approve"]);
  await expect(agent.getByTestId("partner-audit")).toContainText("Registration started for them");
  await agent.reload();
  await expect(agent.getByText("Onboarded by")).toBeVisible();

  // Starting again with the same number opens their page.
  await agent.goto("/en/admin/partners/new");
  await agent.getByLabel("Technician's mobile number").fill(phone);
  await agent.getByLabel("Technician's full name (as on their ID)").fill(name);
  await agent.getByLabel("The technician agreed").check();
  await agent.getByRole("button", { name: "Start registration" }).click();
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/${id}\\?existing=1$`));
  await expect(agent.getByTestId("existing-notice")).toContainText("This number already has an application");
  await agent.goto(`/en/admin/partners/new/${id}/personal`); // the wizard is closed now
  await expect(agent).toHaveURL(new RegExp(`/en/admin/partners/${id}$`));

  // Later the technician logs in with their own number: privacy notice, language, and online.
  const techContext = await browser.newContext();
  try {
    const tech = await techContext.newPage();
    await loginWithTestOtp(tech, phone);
    await expect(tech).toHaveURL(/\/en\/login\/profile/);
    await expect(tech.getByLabel("Full name")).toHaveValue(name);
    await tech.getByRole("checkbox", { name: PRIVACY_CONSENT }).check();
    await tech.getByRole("button", { name: "Continue" }).click();
    await expect(tech).toHaveURL(/\/en\/partner\/language$/);
    await tech.getByTestId("language-en").click();
    await expect(tech).toHaveURL(/\/en\/partner$/);
    const online = tech.getByRole("switch", { name: "Online" });
    await online.click(); // waits until hydrated
    await expect(online).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (await queryDb<{ is_online: number }>("SELECT is_online FROM mechanics WHERE id = ?", [id]))[0]!.is_online).toBe(1);
  } finally {
    await techContext.close();
  }
});

test("a customer's number can't be registered as a technician", async ({ page: agent, browser }) => {
  // A customer account first.
  const customerContext = await browser.newContext();
  const phone = randomTestNumber();
  try {
    const customer = await customerContext.newPage();
    await loginWithTestOtp(customer, phone);
    await customer.getByRole("button", { name: /I need a service/ }).click();
    await expect(customer).toHaveURL(/\/en\/login\/profile/); // the role is saved
  } finally {
    await customerContext.close();
  }

  await loginWithTestOtp(agent, DEMO_ADMIN);
  await agent.goto("/en/admin/partners/new");
  await agent.getByLabel("Technician's mobile number").fill(phone);
  await agent.getByLabel("Technician's full name (as on their ID)").fill("Ravi Kumar");
  await agent.getByLabel("The technician agreed").check();
  await agent.getByRole("button", { name: "Start registration" }).click();
  await expect(agent.getByText("This number belongs to a customer or staff account. Use the technician's own number.")).toBeVisible();
  await expect(agent).toHaveURL(/\/en\/admin\/partners\/new$/);
});
