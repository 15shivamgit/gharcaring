import { expect, test, type Browser } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, photo, queryDb, seedBooking } from "./helpers";

/*
 * P9-T11 (06 §19): the booking's chat between the customer and the assigned technician — each sees
 * the other's message within a few seconds, with an unread badge and one in-app notice; a tapped
 * notice (`?chat=1`) opens it; 24 h after the job it is read-only. P9-T12 (06 §19.4): photos both
 * ways, opened full size on the page. The service's refusals, the photo read rule and the limits are
 * covered in tests/db/800.
 */

async function customerOn(browser: Browser, phone: string, path: string) {
  const context = await browser.newContext();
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
