import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, pickPartnerLanguage, queryDb, randomTestNumber } from "./helpers";

/*
 * P3-T05: staff review a partner application — documents in the viewer, reject with a reason
 * and a document to take again, approve (the partner app unlocks), suspend and reinstate —
 * and every action lands in the audit log. The application itself is set up in the database
 * (the wizard has its own tests); its photos are real files in the e2e uploads folder.
 */

const DEMO_ADMIN = "9999900001";
// playwright.config.ts starts the server with UPLOADS_DIR=../.uploads/e2e (relative to web/).
const UPLOADS = path.resolve("../.uploads/e2e");

async function photoBytes(page: Page, colour: string): Promise<Buffer> {
  const dataUrl = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 400;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 600, 400);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(40, 40, 200, 260);
    return canvas.toDataURL("image/png");
  }, colour);
  return Buffer.from(dataUrl.split(",")[1]!, "base64");
}

/** A submitted application: voter ID front + back, selfie, AC skill, waiting since now. */
async function submittedApplication(page: Page, id: string) {
  const [ac] = await queryDb<{ id: string }>("SELECT id FROM service_categories WHERE slug = 'ac-repair'");
  await queryDb("INSERT IGNORE INTO mechanic_skills (mechanic_id, category_id) VALUES (?, ?)", [id, ac!.id]);
  await queryDb(
    "UPDATE mechanics SET status = 'pending_review', submitted_at = NOW(3), id_kind = 'voter_id', experience_years = 4, base_city = 'Begusarai', languages = JSON_ARRAY('hi', 'mai'), upi_id = 'bhola@upi' WHERE id = ?",
    [id],
  );
  const colours = { id_front: "#1d4ed8", id_back: "#15803d", selfie: "#b45309" } as const;
  for (const [docType, colour] of Object.entries(colours)) {
    const fileId = randomUUID();
    const relative = `mechanic-docs/${id}/${fileId}.png`;
    const bytes = await photoBytes(page, colour);
    await mkdir(path.dirname(path.join(UPLOADS, relative)), { recursive: true });
    await writeFile(path.join(UPLOADS, relative), bytes);
    await queryDb("INSERT INTO files (id, owner_id, kind, path, mime, size_bytes) VALUES (?, ?, 'mechanic_doc', ?, 'image/png', ?)", [fileId, id, relative, bytes.byteLength]);
    await queryDb("INSERT INTO mechanic_documents (id, mechanic_id, doc_type, file_id, status) VALUES (?, ?, ?, ?, 'pending')", [randomUUID(), id, docType, fileId]);
  }
}

test("staff reject, approve, suspend and reinstate a partner; the partner app follows; all audited", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "two browsers: run once");
  test.slow();

  // A technician registers; their application is waiting for review.
  const techContext = await browser.newContext();
  const tech = await techContext.newPage();
  const phone = randomTestNumber();
  await loginWithTestOtp(tech, phone);
  await tech.getByRole("button", { name: /I'm a technician/ }).click();
  await completeProfile(tech, "Bhola Prasad");
  await pickPartnerLanguage(tech);
  await expect(tech).toHaveURL(/\/en\/partner\/onboarding\/personal$/);
  const [row] = await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${phone}`]);
  const id = row!.id;
  await submittedApplication(tech, id);
  await tech.goto("/en/partner");
  await expect(tech).toHaveURL(/\/en\/partner\/status$/);

  // Staff see it on the dashboard and open it from the applications queue.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await loginWithTestOtp(admin, DEMO_ADMIN);
  await expect(admin).toHaveURL(/\/en\/admin$/);
  await admin.getByTestId("attention-applications").click();
  await expect(admin).toHaveURL(/\/en\/admin\/partners$/);
  await expect(admin.getByRole("link", { name: /Applications/ })).toHaveAttribute("aria-current", "page");
  await admin.getByRole("searchbox", { name: "Search" }).fill(phone);
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  await expect(admin).toHaveURL(new RegExp(`q=${phone}`));
  const rows = admin.getByTestId("admin-partners").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Begusarai");
  await expect(rows).toContainText("AC Repair");
  await expect(rows).toContainText(/waiting \d+ min/);
  await rows.getByRole("link", { name: "Bhola Prasad" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "Bhola Prasad" })).toBeVisible();
  await expect(admin.getByTestId("partner-status")).toHaveText("Waiting for review");
  await expect(admin.getByTestId("partner-id-kind")).toHaveText("ID: Voter ID");
  await expect(admin.getByText("UPI: bhola@upi")).toBeVisible();
  await expect(admin.getByTestId("partner-skills")).toHaveText("AC Repair");
  for (const doc of ["id_front", "id_back", "selfie"]) await expect(admin.getByTestId(`doc-${doc}-status`)).toHaveText("To check");

  // The viewer: the real photo, zoom, next, close.
  await admin.getByRole("button", { name: "Open ID front" }).click();
  const viewer = admin.getByRole("dialog", { name: "ID front" });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await expect.poll(() => viewer.getByTestId("viewer-image").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer.getByTestId("viewer-zoom")).toHaveText("150%");
  await viewer.getByRole("button", { name: "Next" }).click();
  await expect(admin.getByRole("dialog", { name: "ID back" })).toBeVisible();
  await expect(admin.getByTestId("viewer-zoom")).toHaveText("100%");
  await admin.keyboard.press("Escape");
  await expect(admin.getByRole("dialog", { name: "ID back" })).toBeHidden();

  // Reject: a reason is required; the front photo must be taken again.
  await admin.getByRole("button", { name: "Reject", exact: true }).click();
  const reject = admin.getByRole("dialog", { name: "Reject application" });
  await reject.getByRole("button", { name: "Reject application" }).click();
  await expect(reject.getByText("Write a reason of at least 5 characters.")).toBeVisible();
  await reject.getByRole("textbox", { name: /Reason/ }).fill("The ID front photo is blurred. Please take it again in daylight.");
  await reject.getByRole("checkbox", { name: "ID front" }).check();
  await reject.getByRole("button", { name: "Reject application" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Application rejected." })).toBeVisible();
  await expect(admin.getByTestId("partner-status")).toHaveText("Rejected");
  await expect(admin.getByTestId("doc-id_front-status")).toHaveText("Asked again");
  await expect(admin.getByTestId("doc-id_back-status")).toHaveText("Accepted");
  await expect(admin.getByTestId("partner-audit").locator('li[data-action="mechanic.reject"]')).toContainText("Take again: ID front");

  // The technician sees the reason and what to redo.
  await tech.reload();
  await expect(tech.getByTestId("status-rejected")).toContainText("The ID front photo is blurred.");
  await expect(tech.getByTestId("status-rejected").getByRole("listitem")).toHaveText(["Front photo of your ID"]);

  // They fix it and resubmit (done in the database here), staff approve.
  await queryDb("UPDATE mechanic_documents SET status = 'pending', review_note = NULL WHERE mechanic_id = ? AND doc_type = 'id_front'", [id]);
  await queryDb("UPDATE mechanics SET status = 'pending_review', submitted_at = NOW(3), rejection_reason = NULL WHERE id = ?", [id]);
  await admin.reload();
  await admin.getByRole("button", { name: "Approve", exact: true }).click();
  const approve = admin.getByRole("dialog", { name: "Approve this partner?" });
  await expect(approve).toContainText("Bhola Prasad can go online");
  await approve.getByRole("button", { name: "Yes, approve" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Approved. The partner app is open for them now." })).toBeVisible();
  await expect(admin.getByTestId("partner-status")).toHaveText("Approved");
  for (const doc of ["id_front", "id_back", "selfie"]) await expect(admin.getByTestId(`doc-${doc}-status`)).toHaveText("Accepted");

  // The partner app unlocks.
  await tech.goto("/en/partner");
  await expect(tech).toHaveURL(/\/en\/partner$/);
  await expect(tech.getByRole("heading", { level: 1 })).toHaveText("Partner home");
  await expect(tech.getByRole("navigation", { name: "App navigation" })).toBeVisible();

  // Suspend (reason required) → the partner is locked out; reinstate → back in.
  await admin.getByRole("button", { name: "Suspend", exact: true }).click();
  const suspend = admin.getByRole("dialog", { name: "Suspend partner" });
  await suspend.getByRole("textbox", { name: /Reason/ }).fill("Repeated no-shows this week");
  await suspend.getByRole("button", { name: "Suspend partner" }).click();
  await expect(admin.getByTestId("partner-status")).toHaveText("Suspended");
  await tech.goto("/en/partner/jobs");
  await expect(tech).toHaveURL(/\/en\/partner\/status$/);
  await expect(tech.getByTestId("status-suspended")).toBeVisible();

  await admin.getByRole("button", { name: "Reinstate", exact: true }).click();
  await admin.getByRole("dialog", { name: "Reinstate partner" }).getByRole("button", { name: "Reinstate" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Partner reinstated." })).toBeVisible();
  await expect(admin.getByTestId("partner-status")).toHaveText("Approved");
  await expect(admin.getByTestId("partner-audit").locator("li")).toHaveCount(4);

  // Every action is in the audit log, by the admin who did it.
  const audit = await queryDb<{ action: string; admin_phone: string }>(
    "SELECT a.action, p.phone AS admin_phone FROM admin_audit_log a JOIN profiles p ON p.id = a.admin_id WHERE a.target_table = 'mechanics' AND a.target_id = ? ORDER BY a.id",
    [id],
  );
  expect(audit.map((a) => a.action)).toEqual(["mechanic.reject", "mechanic.approve", "mechanic.suspend", "mechanic.reinstate"]);
  expect(new Set(audit.map((a) => a.admin_phone))).toEqual(new Set([`+91${DEMO_ADMIN}`]));

  // And the partner is on the Approved tab.
  await admin.getByRole("link", { name: "All partners" }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/partners$/);
  await admin.getByRole("link", { name: /Approved/ }).click();
  await expect(admin).toHaveURL(/\/en\/admin\/partners\?tab=approved$/);
  await admin.getByRole("searchbox", { name: "Search" }).fill(phone);
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  await expect(admin).toHaveURL(new RegExp(`tab=approved&q=${phone}`)); // the search stays on the tab
  await expect(admin.getByTestId("admin-partners").getByRole("link", { name: "Bhola Prasad" })).toBeVisible();

  await techContext.close();
  await adminContext.close();
});

test("partners list works on a phone and the tabs keep their own empty state", async ({ page }) => {
  await loginWithTestOtp(page, DEMO_ADMIN);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.goto("/en/admin/partners?tab=suspended&q=zz-nobody-zz");
  await expect(page.getByRole("link", { name: /Suspended/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("partners-empty")).toHaveText("No partners here match “zz-nobody-zz”.");
  await page.goto("/hi/admin/partners");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("पार्टनर");
  await expect(page.getByRole("link", { name: /आवेदन/ })).toHaveAttribute("aria-current", "page");
});
