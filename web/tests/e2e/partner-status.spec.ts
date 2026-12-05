import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, pickPartnerLanguage, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T04: every application status lands on its own screen — draft → wizard; under review,
 * rejected, suspended → status screen; approved → partner home. The status is set in the
 * database here; the review screens that set it come in P3-T05.
 */

async function landsOn(page: Page, paths: string[], expected: RegExp) {
  for (const path of paths) {
    await page.goto(path);
    await expect(page, `${path} should land on ${expected}`).toHaveURL(expected);
  }
}

test("each status lands on the right screen", async ({ page }) => {
  test.slow();
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(page, "Ramesh Kumar");
  await pickPartnerLanguage(page);
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/); // a new technician starts registering at once
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  const id = row!.id;
  const setStatus = (status: string, reason: string | null = null) =>
    queryDb("UPDATE mechanics SET status = ?, rejection_reason = ? WHERE id = ?", [status, reason, id]);

  // draft: the status screen and the app tabs send them back to registration.
  await landsOn(page, ["/en/partner", "/en/partner/status", "/en/partner/jobs"], /\/en\/partner\/onboarding\/personal$/);

  // Under review: everything leads to the status screen; no bottom nav, sign out offered.
  await setStatus("pending_review");
  await landsOn(page, ["/en/partner", "/en/partner/jobs", "/en/partner/profile", "/en/partner/onboarding/skills"], /\/en\/partner\/status$/);
  await expect(page.getByTestId("status-pending")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("We're checking your application");
  await expect(page.getByTestId("usual-time")).toHaveText("This usually takes up to 2 working days.");
  await expect(page.getByRole("navigation", { name: "App navigation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.goto("/hi/partner/status");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("हम आपका आवेदन जाँच रहे हैं");

  // Rejected: the reason, what to take again, and edit & resubmit back into the wizard.
  await setStatus("rejected", "Your ID photo is blurred. Please take it again.");
  await queryDb("UPDATE mechanics SET id_kind = 'voter_id' WHERE id = ?", [id]); // a submitted application has its ID kind
  const fileId = randomUUID();
  await queryDb("INSERT INTO files (id, owner_id, kind, path, mime, size_bytes) VALUES (?, ?, 'mechanic_doc', ?, 'image/webp', 100)", [
    fileId,
    id,
    `mechanic-docs/${id}/${fileId}.webp`,
  ]);
  await queryDb("INSERT INTO mechanic_documents (id, mechanic_id, doc_type, file_id, status, review_note) VALUES (?, ?, 'id_front', ?, 'rejected', ?)", [
    randomUUID(),
    id,
    fileId,
    "Blurred",
  ]);
  await landsOn(page, ["/en/partner", "/en/partner/earnings"], /\/en\/partner\/status$/);
  await expect(page.getByTestId("status-rejected")).toContainText("Your ID photo is blurred. Please take it again.");
  await expect(page.getByTestId("status-rejected")).toContainText("Please add these again:");
  await expect(page.getByTestId("status-rejected").getByRole("listitem")).toHaveText(["Front photo of your ID"]);
  await page.getByRole("link", { name: "Edit & resubmit" }).click();
  await expect(page).toHaveURL(/\/en\/partner\/onboarding\/personal$/); // resumes at the first step with something missing
  await landsOn(page, ["/en/partner/onboarding/documents"], /\/en\/partner\/onboarding\/documents$/); // the wizard is open again
  await expect(page.getByTestId("doc-id_front-status")).toHaveText("Our team asked for a new photo: Blurred");

  // Suspended: no wizard, no app — contact support.
  await setStatus("suspended");
  await landsOn(page, ["/en/partner", "/en/partner/onboarding", "/en/partner/profile"], /\/en\/partner\/status$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your partner account is paused");

  // Approved: partner home with the bottom nav; the wizard and status screen send them home.
  await setStatus("approved");
  await landsOn(page, ["/en/partner/status", "/en/partner/onboarding/personal"], /\/en\/partner$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Partner home");
  await expect(page.getByRole("navigation", { name: "App navigation" })).toBeVisible();
  await landsOn(page, ["/en/partner/jobs"], /\/en\/partner\/jobs$/);
});
