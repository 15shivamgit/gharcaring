import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, queryDb, unusedTestNumber } from "./helpers";

/*
 * AC-T17 (09 §6.8): the owner invites a desk agent by phone; they sign in, give their name and
 * consent and see the ops agent menus. The owner makes them finance (their next page shows it),
 * deactivates them (signed out at once) and reactivates them. Every step is in the audit log.
 */

const DEMO_ADMIN = "9999900001"; // super admin (seed --demo)

test.skip(({ isMobile }) => isMobile, "the desktop admin console; run once");

const menu = (page: Page) => page.getByRole("complementary").getByTestId("admin-nav").getByRole("listitem");

test("invite a staff member, change their role, deactivate and reactivate them", async ({ page: owner, browser }) => {
  test.slow();
  const phone = await unusedTestNumber();

  await loginWithTestOtp(owner, DEMO_ADMIN);
  await expect(owner).toHaveURL(/\/en\/admin$/);
  await owner.getByRole("complementary").getByRole("link", { name: "Staff & roles" }).click();
  await expect(owner).toHaveURL(/\/en\/admin\/staff$/);

  // Invite: number, name, role, city.
  const invite = owner.getByTestId("staff-invite").filter({ visible: true });
  await invite.getByLabel("Mobile number").fill(phone);
  await invite.getByLabel("Full name").fill("Naya Desk");
  await invite.getByRole("combobox", { name: "Role" }).selectOption("ops_agent");
  await expect(invite.getByText("Bookings, phone bookings, customers and complaints in their cities.")).toBeVisible();
  await invite.getByLabel("Begusarai").check();
  await invite.getByRole("button", { name: "Invite" }).click();
  await expect(owner).toHaveURL(/\/en\/admin\/staff\/[\w-]+\?invited=1$/);
  const id = owner.url().match(/staff\/([\w-]+)\?/)![1]!;
  await expect(owner.getByTestId("staff-invited").filter({ visible: true })).toContainText(`sign in with +91${phone}`);
  await expect(owner.getByTestId("staff-mfa").filter({ visible: true })).toHaveText("Not set up");

  // They sign in: name and consent first, then the ops agent menus.
  const theirs = await browser.newContext();
  try {
    const desk = await theirs.newPage();
    await loginWithTestOtp(desk, phone);
    await expect(desk).toHaveURL(/\/en\/login\/profile/);
    await expect(desk.getByLabel("Full name")).toHaveValue("Naya Desk");
    await completeProfile(desk, "Naya Desk");
    await expect(desk).toHaveURL(/\/en\/admin$/);
    await expect(menu(desk)).toHaveText(["Dashboard", "Bookings", /^Dispatch/, "Live map", /^Warranty re-visits/, "Partners", "Quality", /^Customers/, /^Complaints/, /^Leads/, "Reports"]);

    // The owner makes them finance, for every city: their next page shows the finance menus.
    await owner.goto(`/en/admin/staff/${id}`);
    const access = owner.getByTestId("staff-access").filter({ visible: true });
    await access.getByRole("combobox", { name: "Role" }).selectOption("finance");
    await access.getByLabel("Begusarai").uncheck();
    await access.getByRole("button", { name: "Save changes" }).click();
    await expect(access.getByText("Saved. It applies on their next page load.")).toBeVisible();
    await desk.reload();
    await expect(menu(desk)).toHaveText(["Dashboard", "Bookings", /^Warranty re-visits/, "Partners", "Quality", /^Customers/, "Payments", "Payouts", "Reports"]);

    // Deactivate: the reason; their sessions end and their next page is "No access" (the session
    // cookie cache can keep them signed in for up to 5 minutes, ADR-036).
    const actions = owner.getByTestId("staff-actions").filter({ visible: true });
    await actions.getByRole("button", { name: "Deactivate" }).click();
    const dialog = owner.getByRole("dialog", { name: "Deactivate this staff member?" });
    await dialog.getByLabel("Reason").fill("Moved to another branch");
    await dialog.getByRole("button", { name: "Deactivate" }).click();
    await expect(owner.getByTestId("staff-status").filter({ visible: true })).toHaveText("Deactivated");
    expect(await queryDb("SELECT id FROM session WHERE user_id = ?", [id])).toEqual([]);
    await desk.goto("/en/admin/bookings");
    await expect(desk).toHaveURL(/\/en\/(admin\/no-access|login)/);

    // Reactivate.
    await actions.getByRole("button", { name: "Reactivate" }).click();
    await expect(owner.getByTestId("staff-status").filter({ visible: true })).toHaveText("Active");
  } finally {
    await theirs.close();
  }

  // The list shows them; the audit log has every step.
  await owner.goto("/en/admin/staff");
  await expect(owner.getByTestId("staff-list").filter({ visible: true }).locator(`a[href="/en/admin/staff/${id}"]`).first()).toBeVisible();
  const audit = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE target_id = ? AND action LIKE 'staff.%' ORDER BY id", [id]);
  expect(audit.map((a) => a.action)).toEqual(["staff.invite", "staff.update", "staff.deactivate", "staff.reactivate"]);
});
