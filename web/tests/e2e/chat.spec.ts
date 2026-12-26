import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { axeIssues, describeIssues } from "./axe";
import { approvedPartner, loginWithTestOtp, photo, queryDb, seedBooking, staffMember } from "./helpers";

/*
 * P9-T11 (06 §19): the booking's chat between the customer and the assigned technician — each sees
 * the other's message within a few seconds, with an unread badge and one in-app notice; a tapped
 * notice (`?chat=1`) opens it; 24 h after the job it is read-only. P9-T12 (06 §19.4): photos both
 * ways, opened full size on the page. P9-T13 (06 §19.5): a side reports a message, staff read the chat
 * and hide it, both sides see it removed; the cron deletes the chat 180 days after the job. The
 * service's refusals, the photo read rule and the limits are covered in tests/db/800 and 810.
 */

const CRON_SECRET = "e2e-cron-secret-for-tests-only-000000"; // playwright.config.ts

/**
 * No critical or serious accessibility issue on the page as it is now (its context needs `bypassCSP`).
 * Checked from the top: a button half under the sticky header counts as a too-small target.
 */
async function accessible(page: Page, what: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const issues = await axeIssues(page);
  expect(issues, describeIssues(what, issues)).toEqual([]);
}

async function customerOn(browser: Browser, phone: string, path: string, options: BrowserContextOptions = {}) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, path);
  return { context, page };
}

test("the customer and the technician chat about the visit; after 24 h the chat is read-only", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page, "Raju Sharma");
  const { id, phone } = await seedBooking(browser);
  const customer = await customerOn(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  try {
    // Pending: nobody to chat with yet.
    await expect(c.getByTestId("mechanic-finding")).toBeVisible();
    await expect(c.getByTestId("chat-button")).toHaveCount(0);

    await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);
    await c.reload();
    const open = c.getByTestId("mechanic-card").getByRole("button", { name: "Chat with Raju" });
    await open.click();
    const panel = c.getByRole("dialog", { name: "Chat with Raju" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("No messages yet.");
    await panel.getByRole("textbox", { name: "Message" }).fill("Gate no. 2, near the temple");
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.getByTestId("chat-mine")).toContainText("Gate no. 2, near the temple");
    await expect(panel.getByTestId("chat-mine")).toContainText(/\d{1,2}:\d{2} [ap]m/);

    // The technician: a badge on the job page and one notice; opening reads it, the reply goes back.
    await page.goto(`/en/partner/jobs/${id}`);
    const chat = page.getByTestId("chat-button");
    await expect(chat.getByTestId("chat-unread")).toHaveText("1, 1 unread");
    await expect.poll(async () => (await queryDb("SELECT id FROM notifications WHERE booking_id = ? AND type = 'job_chat_message' AND read_at IS NULL", [id])).length).toBe(1);
    await chat.click();
    const job = page.getByRole("dialog", { name: "Chat with customer" });
    await expect(job.getByTestId("chat-theirs")).toContainText("Gate no. 2, near the temple");
    await expect(chat.getByTestId("chat-unread")).toHaveCount(0);
    await expect.poll(async () => (await queryDb("SELECT id FROM notifications WHERE booking_id = ? AND type = 'job_chat_message' AND read_at IS NULL", [id])).length).toBe(0);
    await job.getByRole("textbox", { name: "Message" }).fill("OK, reaching by 2 pm");
    await job.getByRole("button", { name: "Send" }).click();
    await expect(job.getByTestId("chat-mine")).toContainText("OK, reaching by 2 pm");

    // The customer's open chat gets it within a poll or two.
    await expect(panel.getByTestId("chat-theirs")).toContainText("OK, reaching by 2 pm", { timeout: 15_000 });
    await expect(panel.getByTestId("chat-mine")).toHaveCount(1);
    const [stored] = await queryDb<{ n: number }>("SELECT COUNT(*) AS n FROM booking_messages WHERE booking_id = ?", [id]);
    expect(Number(stored!.n)).toBe(2);

    // A tapped notice opens the chat with the page.
    await job.getByRole("button", { name: "Close chat" }).click();
    await page.goto(`/en/partner/jobs/${id}?chat=1`);
    await expect(page.getByRole("dialog", { name: "Chat with customer" }).getByTestId("chat-theirs")).toContainText("Gate no. 2");

    // Completed 25 h ago: read-only on both sides.
    await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 25 HOUR, payment_status = 'paid', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    await c.goto(`/en/app/bookings/${id}?chat=1`);
    const closed = c.getByRole("dialog", { name: "Chat with Raju" });
    await expect(closed.getByTestId("chat-theirs")).toContainText("OK, reaching by 2 pm");
    await expect(closed.getByTestId("chat-closed")).toHaveText("Chat closed — call GharCare for help");
    await expect(closed.getByRole("textbox")).toHaveCount(0);
    await page.goto(`/en/partner/jobs/${id}?chat=1`);
    await expect(page.getByRole("dialog", { name: "Chat with customer" }).getByTestId("chat-closed")).toHaveText("Chat closed");
  } finally {
    await customer.context.close();
  }
});

test("Hindi: the chat panel in Hindi", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page, "Mohan Kumar");
  const { id, phone } = await seedBooking(browser);
  await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'on_the_way', assigned_at = UTC_TIMESTAMP(3), journey_started_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);
  const customer = await customerOn(browser, phone, `/en/app/bookings/${id}`);
  try {
    const c = customer.page;
    await c.goto(`/hi/app/bookings/${id}`);
    await c.getByRole("button", { name: "Mohan से चैट करें" }).click();
    const panel = c.getByRole("dialog", { name: "Mohan से चैट" });
    await expect(panel).toContainText("अभी कोई संदेश नहीं।");
    await panel.getByRole("textbox", { name: "संदेश" }).fill("रिमोट साथ लाइए");
    await panel.getByRole("button", { name: "भेजें" }).click();
    await expect(panel.getByTestId("chat-mine")).toContainText("रिमोट साथ लाइए");
    await expect(panel.getByText("आज")).toBeVisible();
  } finally {
    await customer.context.close();
  }
});

test("photos: each side sends one and sees the other's, full size on the page; nobody else can open it", async ({ page, browser }) => {
  test.slow();
  const mechanicId = await approvedPartner(page, "Raju Sharma");
  const { id, phone } = await seedBooking(browser);
  await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);
  const customer = await customerOn(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  try {
    await c.getByTestId("mechanic-card").getByRole("button", { name: "Chat with Raju" }).click();
    const panel = c.getByRole("dialog", { name: "Chat with Raju" });
    await expect(panel).toContainText("No messages yet.");
    // Disabled until the chat has loaded: setInputFiles doesn't wait for that.
    await expect(panel.getByLabel("Add a photo")).toBeEnabled();
    await panel.getByLabel("Add a photo").setInputFiles(await photo(c, "plate.png"));
    await expect(panel.getByRole("img", { name: "Photo to send" })).toBeVisible();
    const words = panel.getByRole("textbox", { name: "Message" });
    await expect(words).toHaveAttribute("placeholder", "Add a message (optional)");
    await words.fill("Model plate");
    await panel.getByRole("button", { name: "Send" }).click();
    const mine = panel.getByTestId("chat-mine");
    await expect(mine).toContainText("Model plate");
    await expect(mine).toContainText(/\d{1,2}:\d{2} [ap]m/);
    await expect(mine.getByRole("button", { name: "Open the photo" })).toBeVisible();
    await expect(panel.getByRole("img", { name: "Photo to send" })).toHaveCount(0);

    // Stored as a chat photo with its size (900 × 1200 stays as it is: under 1600 px).
    const [row] = await queryDb<{ photo_file_id: string; photo_width: number; photo_height: number; kind: string }>(
      "SELECT m.photo_file_id, m.photo_width, m.photo_height, f.kind FROM booking_messages m JOIN files f ON f.id = m.photo_file_id WHERE m.booking_id = ?",
      [id],
    );
    expect(row).toMatchObject({ photo_width: 900, photo_height: 1200, kind: "chat_photo" });

    // The technician: the photo in the bubble, opened full size; Close and Esc leave the chat open.
    await page.goto(`/en/partner/jobs/${id}?chat=1`);
    const job = page.getByRole("dialog", { name: "Chat with customer" });
    const theirs = job.getByTestId("chat-theirs");
    await expect(theirs).toContainText("Model plate");
    const thumb = theirs.getByRole("button", { name: "Open the photo" });
    await expect.poll(() => thumb.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(900);
    await thumb.click();
    const viewer = page.getByRole("dialog", { name: "Photo, full size" });
    await expect(viewer.getByRole("img", { name: "Photo, full size" })).toBeVisible();
    await viewer.getByRole("button", { name: "Close photo" }).click();
    await expect(viewer).toBeHidden();
    await expect(job).toBeVisible();
    await thumb.click();
    await expect(viewer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(job).toBeVisible();

    // One back without words; the customer's open chat gets it.
    await expect(job.getByLabel("Add a photo")).toBeEnabled();
    await job.getByLabel("Add a photo").setInputFiles(await photo(page, "fixed.png"));
    await expect(job.getByRole("img", { name: "Photo to send" })).toBeVisible();
    await job.getByRole("button", { name: "Send" }).click();
    await expect(job.getByTestId("chat-mine").getByRole("button", { name: "Open the photo" })).toBeVisible();
    await expect(job.getByTestId("chat-mine")).toContainText(/\d{1,2}:\d{2} [ap]m/);
    await expect(panel.getByTestId("chat-theirs").getByRole("button", { name: "Open the photo" })).toBeVisible({ timeout: 15_000 });

    // Only the booking's people: the technician's session opens it, a signed-out one gets 404.
    expect((await page.request.get(`/api/files/${row!.photo_file_id}`)).status()).toBe(200);
    const anon = await browser.newContext();
    try {
      expect((await anon.request.get(`/api/files/${row!.photo_file_id}`)).status()).toBe(404);
    } finally {
      await anon.close();
    }
  } finally {
    await customer.context.close();
  }
});

test("a reported message: staff find it on the dashboard, read the chat and hide it; both sides see it removed", async ({ page, browser, request }) => {
  test.setTimeout(240_000); // three sign-ins, and the open panels poll every 15 s after a quiet minute
  const mechanicId = await approvedPartner(page, "Raju Sharma");
  const { id, phone } = await seedBooking(browser);
  await queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, id]);
  const [booking] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  const customer = await customerOn(browser, phone, `/en/app/bookings/${id}`, { bypassCSP: true });
  const c = customer.page;
  const agent = await staffMember("ops_agent", [], "Asha Singh");
  const staff = await customerOn(browser, agent, "/en/admin", { bypassCSP: true });
  const s = staff.page;
  try {
    // The technician writes something they shouldn't; the customer's open chat gets it.
    await c.getByTestId("mechanic-card").getByRole("button", { name: "Chat with Raju" }).click();
    const panel = c.getByRole("dialog", { name: "Chat with Raju" });
    await expect(panel).toContainText("No messages yet.");
    await page.goto(`/en/partner/jobs/${id}?chat=1`);
    const job = page.getByRole("dialog", { name: "Chat with customer" });
    await job.getByRole("textbox", { name: "Message" }).fill("Pay me directly, it is cheaper");
    await job.getByRole("button", { name: "Send" }).click();
    const mine = job.getByTestId("chat-mine");
    await expect(mine).toContainText(/\d{1,2}:\d{2} [ap]m/);
    await expect(mine.locator("..").getByTestId("chat-report-open")).toHaveCount(0);
    const theirs = panel.getByTestId("chat-theirs");
    await expect(theirs).toContainText("Pay me directly, it is cheaper", { timeout: 20_000 });

    // The customer reports it; the chat stays open behind the sheet.
    await panel.getByRole("button", { name: "Report this message" }).click();
    const sheet = c.getByRole("dialog", { name: "Report this message" });
    await expect(sheet).toContainText("Pay me directly, it is cheaper");
    await sheet.getByRole("button", { name: "Report", exact: true }).click();
    await expect(sheet.getByRole("alert")).toHaveText("Pick a reason.");
    await sheet.getByText("Wants to pay or work outside GharCare").click();
    await accessible(c, "report sheet");
    await sheet.getByRole("button", { name: "Report", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(panel).toBeVisible();
    await expect(theirs).toContainText("· Reported");
    await expect(panel.getByRole("button", { name: "Report this message" })).toHaveCount(0);
    await accessible(c, "chat panel");

    // Staff: Needs attention → the booking at its Chat card, closed at first.
    await s.goto("/en/admin");
    await s.getByTestId("attention-reported-chats").getByRole("link", { name: new RegExp(booking!.code) }).click();
    await expect(s).toHaveURL(new RegExp(`/en/admin/bookings/${id}#chat$`));
    const card = s.getByTestId("admin-chat").filter({ visible: true });
    await expect(card).toContainText("1 message");
    await expect(card.getByTestId("admin-chat-reports")).toHaveText("1 reported");
    await expect(card).toBeInViewport();
    await expect(card).not.toContainText("Pay me directly");
    await card.getByRole("button", { name: "Read the chat" }).click();
    const message = card.getByTestId("admin-chat-technician");
    await expect(message).toContainText("Raju Sharma · Technician");
    await expect(message).toContainText("Pay me directly, it is cheaper");
    await expect(message).toContainText("Reported: Wants to pay or work outside GharCare");
    await accessible(s, "staff Chat card");

    // Hide it, with a reason.
    await card.getByRole("button", { name: "Hide" }).click();
    const confirm = s.getByRole("dialog", { name: "Hide this message?" });
    await confirm.getByRole("textbox", { name: /^Reason/ }).fill("Asks for cash outside the app");
    await confirm.getByRole("button", { name: "Hide message" }).click();
    await expect(confirm).toBeHidden();
    await expect(message).toContainText("Hidden from both sides by Asha Singh");
    await expect(message).toContainText("Reason: Asks for cash outside the app");
    await expect(card.getByTestId("admin-chat-reports")).toHaveCount(0);

    // Both open panels learn of it at their next poll (15 s after a quiet minute).
    await expect(theirs).toContainText("Message removed by GharCare", { timeout: 30_000 });
    await expect(theirs).not.toContainText("Pay me directly");
    await expect(mine).toContainText("Message removed by GharCare", { timeout: 30_000 });
    await expect(mine).not.toContainText("Pay me directly");
    await accessible(c, "chat panel with a removed message");

    // Shown again: back on the customer's screen.
    await card.getByRole("button", { name: "Show again" }).click();
    await expect(card.getByRole("status")).toHaveText("Message shown again");
    await expect(theirs).toContainText("Pay me directly, it is cheaper", { timeout: 30_000 });
    const audits = await queryDb<{ action: string }>("SELECT action FROM admin_audit_log WHERE target_id = ? ORDER BY id", [id]);
    expect(audits.map((a) => a.action)).toEqual(["chat.view", "chat.hide", "chat.unhide"]);

    // 180 days after the job the cron deletes the chat: no Chat button, no Chat card.
    await queryDb("UPDATE bookings SET status = 'completed', completed_at = UTC_TIMESTAMP(3) - INTERVAL 181 DAY, payment_status = 'paid', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    expect((await request.get("/api/cron/chat-cleanup")).status()).toBe(401);
    const run = await request.get("/api/cron/chat-cleanup", { headers: { "x-cron-secret": CRON_SECRET } });
    expect(run.status()).toBe(200);
    expect(((await run.json()) as { bookings: number }).bookings).toBeGreaterThanOrEqual(1);
    expect(await queryDb("SELECT id FROM booking_messages WHERE booking_id = ?", [id])).toHaveLength(0);
    await c.goto(`/en/app/bookings/${id}`);
    await expect(c.getByRole("heading", { level: 1 }).filter({ visible: true })).toBeVisible();
    await expect(c.getByTestId("chat-button")).toHaveCount(0);
    await s.goto(`/en/admin/bookings/${id}`);
    await expect(s.getByTestId("admin-timeline")).toBeVisible();
    await expect(s.getByTestId("admin-chat")).toHaveCount(0);
  } finally {
    await customer.context.close();
    await staff.context.close();
  }
});
