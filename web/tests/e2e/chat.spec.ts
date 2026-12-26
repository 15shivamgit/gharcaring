import { expect, test, type Browser } from "@playwright/test";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking } from "./helpers";

/*
 * P9-T11 (06 §19): the booking's chat between the customer and the assigned technician — each sees
 * the other's message within a few seconds, with an unread badge and one in-app notice; a tapped
 * notice (`?chat=1`) opens it; 24 h after the job it is read-only. The service's refusals and limits
 * are covered in tests/db/800.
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
