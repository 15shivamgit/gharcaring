import { expect, test, type Page } from "@playwright/test";
import { completeProfile, loginWithTestOtp, randomTestNumber } from "./helpers";

// Needs MySQL (`pnpm db:up`). P1-T06 profile screen + P1-T05 sign out.

async function newCustomer(page: Page, name = "Ravi Kumar") {
  const phone = randomTestNumber();
  await loginWithTestOtp(page, phone);
  await page.getByRole("button", { name: /I need a service/ }).click();
  await completeProfile(page, name);
  await expect(page).toHaveURL(/\/en\/app$/);
  return phone;
}

/** A large, noisy photo (worst case for compression), made by the browser as a PNG. */
async function bigPhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d")!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = (i / 4) % 256;
      image.data[i + 1] = Math.random() * 256;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return Buffer.from(base64, "base64");
}

test.describe("profile (P1-T06)", () => {
  test("shows the phone, edits the name and uploads a photo under 100 KB", async ({ page }) => {
    const phone = await newCustomer(page);
    await page.goto("/en/app/profile");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Profile");
    await expect(page.getByTestId("profile-phone")).toHaveText(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
    const card = page.getByTestId("profile-card");
    await expect(card.getByRole("heading", { level: 2 })).toHaveText("Ravi Kumar");
    await expect(card.getByText(/^Member since \w+ \d{4}$/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Add photo" })).toBeVisible();

    // The name form opens from "Edit name".
    const name = page.getByLabel("Full name");
    await expect(name).toBeHidden();
    await card.getByText("Edit name").click();
    await expect(name).toHaveValue("Ravi Kumar");
    await name.fill("R");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "at least 2 letters" })).toBeVisible();
    await name.fill("Ravi Kumar Singh");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByText("Name saved.")).toBeVisible();
    await expect(card.getByRole("heading", { level: 2 })).toHaveText("Ravi Kumar Singh");
    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue("Ravi Kumar Singh");

    const photo = await bigPhoto(page);
    expect(photo.byteLength).toBeGreaterThan(1_000_000);
    await page.locator('input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: photo });
    await expect(page.getByRole("img", { name: "New photo preview" })).toBeVisible();
    await page.getByRole("button", { name: "Save photo" }).click();
    await expect(page.getByText("Photo updated.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Change photo" })).toBeVisible();

    const avatar = page.getByRole("img", { name: "Your profile photo" });
    await expect(avatar).toBeVisible();
    const src = await avatar.getAttribute("src");
    expect(src).toMatch(/^\/api\/files\/[0-9a-f-]{36}$/);

    // Served from the private folder through the API; public + cacheable; small.
    const response = await page.request.get(src!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/^image\/(webp|jpeg)$/);
    expect(response.headers()["cache-control"]).toContain("public");
    expect((await response.body()).byteLength).toBeLessThan(100 * 1024);

    // Replacing it gives a new id; the old one is gone.
    await page.locator('input[type="file"]').setInputFiles({ name: "photo2.png", mimeType: "image/png", buffer: photo });
    await page.getByRole("button", { name: "Save photo" }).click();
    await expect(avatar).not.toHaveAttribute("src", src!);
    expect((await page.request.get(src!)).status()).toBe(404);
  });

  test("language preference is saved on the account and follows the user to a new device", async ({
    page,
    context,
  }) => {
    const phone = await newCustomer(page);
    await page.goto("/en/app/profile");
    await page.getByRole("button", { name: "हिंदी" }).click();
    await expect(page).toHaveURL(/\/hi\/app\/profile$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("प्रोफ़ाइल");
    await expect(page.getByRole("button", { name: /हिंदी/ })).toHaveAttribute("aria-pressed", "true");

    // "New phone": no cookies at all, logging in from the English login page.
    await context.clearCookies();
    await loginWithTestOtp(page, phone);
    await expect(page).toHaveURL(/\/hi\/app$/);

    // Switching with the top-bar toggle is saved too.
    const saved = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined,
    );
    await page.getByRole("banner").getByRole("link", { name: /^EN/ }).click();
    await expect(page).toHaveURL(/\/en\/app$/);
    await saved;

    await context.clearCookies();
    await loginWithTestOtp(page, phone);
    await expect(page).toHaveURL(/\/en\/app$/);
  });
});

test.describe("sign out (P1-T05)", () => {
  test("clears the session and goes home; the app is closed afterwards", async ({ page, context }) => {
    await newCustomer(page);
    await page.goto("/en/app/profile");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/en$/);

    const cookies = await context.cookies();
    expect(cookies.some((c) => c.name.includes("session_token"))).toBe(false);

    await page.goto("/en/app/profile");
    await expect(page).toHaveURL(/\/en\/login\?next=%2Fen%2Fapp%2Fprofile$/);
  });
});
