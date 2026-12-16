import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { base32Bytes, e2eTotp, loginWithTestOtp, queryDb, TEST_OTP, unusedTestNumber } from "./helpers";

/*
 * P8-T04 (guides/05 §4.1): staff need two-step sign-in. A new staff account can't open the console
 * until it sets up an authenticator (key + 10 backup codes shown once, first code turns it on);
 * from then on every sign-in asks for the app's code or one backup code, each backup code works once,
 * and the plugin's own enable / disable endpoints are closed.
 */

test.skip(({ isMobile }) => isMobile, "sign-in flow; run once");

async function newStaff(): Promise<{ phone: string; id: string }> {
  const phone = await unusedTestNumber();
  const id = randomUUID();
  await queryDb("INSERT INTO user (id, name, email, phone_number, phone_number_verified) VALUES (?, ?, ?, ?, 1)", [id, "Mfa Desk", `${phone}@test.gharcare.invalid`, `+91${phone}`]);
  await queryDb("INSERT INTO profiles (id, phone, role, full_name, consent_version, consent_at) VALUES (?, ?, 'admin', ?, '2026-12-01', UTC_TIMESTAMP(3))", [id, `+91${phone}`, "Mfa Desk"]);
  await queryDb("INSERT INTO staff_members (user_id, staff_role, cities) VALUES (?, 'ops_manager', '[]')", [id]);
  return { phone, id };
}

test("new staff set up two-step sign-in, then sign in with the app code or a backup code once", async ({ browser }) => {
  test.slow(); // three sign-ins
  const { phone, id } = await newStaff();

  // 1. First sign-in: no authenticator yet → setup; the console stays closed.
  const first = await browser.newContext();
  let key = "";
  let backupCodes: string[] = [];
  try {
    const page = await first.newPage();
    await loginWithTestOtp(page, phone, undefined, { mfa: false });
    await expect(page).toHaveURL(/\/en\/login\/two-factor\/setup/);
    await page.goto("/en/admin");
    await expect(page).toHaveURL(/\/en\/login\/two-factor\/setup/);
    await expect(page.getByRole("heading", { name: "Set up two-step sign-in" })).toBeVisible();

    // The plugin's own endpoints are closed: a stolen session can't turn the step off or on.
    for (const path of ["enable", "disable", "get-totp-uri", "generate-backup-codes"]) {
      const res = await page.request.post(`/api/auth/two-factor/${path}`, { data: {} });
      expect(res.status(), path).toBe(404);
    }

    await page.getByRole("button", { name: "Set up now" }).click();
    key = (await page.getByTestId("mfa-key").textContent()) ?? "";
    expect(key).toMatch(/^[A-Z2-7]{4}( [A-Z2-7]{1,4})+$/);
    await expect(page.getByRole("link", { name: "Open in authenticator app" })).toHaveAttribute("href", /^otpauth:\/\/totp\/GharCare%20Admin:/);
    backupCodes = await page.getByTestId("mfa-backup-codes").locator("li").allTextContents();
    expect(backupCodes).toHaveLength(10);

    // Turning it on waits for "I have saved these"; a wrong code is refused.
    const confirm = page.getByRole("button", { name: "Turn on two-step sign-in" });
    await expect(confirm).toBeDisabled();
    await page.getByRole("checkbox", { name: "I have saved these backup codes" }).check();
    const secret = base32Bytes(key);
    const right = e2eTotp(secret);
    await page.getByLabel("6-digit code").fill(right === "000000" ? "111111" : "000000");
    await confirm.click();
    await expect(page.getByText("That code is wrong.")).toBeVisible();
    await page.getByLabel("6-digit code").fill(e2eTotp(secret));
    await confirm.click();
    await expect(page).toHaveURL(/\/en\/admin(\?|$)/);

    const [user] = await queryDb<{ on: number }>("SELECT two_factor_enabled AS `on` FROM user WHERE id = ?", [id]);
    expect(user?.on).toBe(1);
    const audit = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE admin_id = ? AND action = 'staff.mfa_enrolled'", [id]);
    expect(audit).toHaveLength(1);
  } finally {
    await first.close();
  }

  // 2. Next sign-in asks for the code; a wrong one is refused, a backup code lets them in.
  const second = await browser.newContext();
  try {
    const page = await second.newPage();
    await page.goto("/en/login");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("button", { name: "Send OTP" }).click();
    await page.getByLabel("6-digit OTP").fill(TEST_OTP);
    await expect(page).toHaveURL(/\/en\/login\/two-factor$/);
    await expect(page.getByRole("heading", { name: "Two-step sign-in" })).toBeVisible();
    // Without the code there is no session: the console sends back to sign-in.
    const blocked = await second.newPage();
    await blocked.goto("/en/admin");
    await expect(blocked).toHaveURL(/\/en\/login/);
    await blocked.close();

    const right = e2eTotp(base32Bytes(key));
    await page.getByLabel("6-digit code").fill(right === "000000" ? "111111" : "000000");
    await expect(page.getByText("That code is wrong.")).toBeVisible();
    await page.getByRole("button", { name: "Use a backup code" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page).toHaveURL(/\/en\/admin(\?|$)/);
  } finally {
    await second.close();
  }

  // 3. The same backup code doesn't work twice; the app code does.
  const third = await browser.newContext();
  try {
    const page = await third.newPage();
    await page.goto("/en/login");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("button", { name: "Send OTP" }).click();
    await page.getByLabel("6-digit OTP").fill(TEST_OTP);
    await expect(page).toHaveURL(/\/en\/login\/two-factor$/);
    await page.getByRole("button", { name: "Use a backup code" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]!);
    await page.getByRole("button", { name: "Verify" }).click();
    await expect(page.getByText("That code is wrong.")).toBeVisible();
    await page.getByRole("button", { name: "Use the authenticator app" }).click();
    await page.getByLabel("6-digit code").fill(e2eTotp(base32Bytes(key)));
    await expect(page).toHaveURL(/\/en\/admin(\?|$)/);
  } finally {
    await third.close();
  }
});
