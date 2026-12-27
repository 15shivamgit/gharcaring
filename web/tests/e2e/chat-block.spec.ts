import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectAccessible } from "./axe";
import { approvedPartner, loginWithTestOtp, queryDb, seedBooking, staffMember } from "./helpers";

/*
 * P9-T14 (06 §19.6): "Block" in the chat, which Google Play asks of an app with one-to-one messages.
 * The customer blocks the technician, or the technician the customer: the chat closes for both, the
 * other side only sees that it is closed, staff see who blocked whom and need a reason to put them
 * together again, and only the one who blocked undoes it, in the chat or in their profile. Dispatch
 * passing the pair over and the refusals are covered in tests/db/250, 400 and 830.
 */

/** A signed-in page of its own at this path; axe needs `bypassCSP`. */
async function signedIn(browser: Browser, phone: string, path: string) {
  const context = await browser.newContext({ bypassCSP: true });
  const page = await context.newPage();
  await loginWithTestOtp(page, phone, path);
  return { context, page };
}

const assign = (bookingId: string, mechanicId: string) =>
  queryDb("UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [mechanicId, bookingId]);

/** Opens the booking's chat from its page. */
async function openChat(page: Page, path: string, title: string) {
  await page.goto(path);
  await page.getByTestId("chat-button").filter({ visible: true }).click();
  return page.getByRole("dialog", { name: title });
}

test("the customer blocks the technician: closed for both, staff need a reason to assign them again; undone in the profile", async ({ page, browser }) => {
  test.setTimeout(240_000); // three sign-ins, and the open panels poll every 15 s after a quiet minute
  const mechanicId = await approvedPartner(page, "Raju Sharma");
  const { id, phone } = await seedBooking(browser);
  // With the skill, so that the block is the only reason not to assign them.
  await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, category_id FROM bookings WHERE id = ?", [mechanicId, id]);
  await assign(id, mechanicId);
  const [booking] = await queryDb<{ code: string }>("SELECT code FROM bookings WHERE id = ?", [id]);
  const customer = await signedIn(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  const staff = await signedIn(browser, await staffMember("ops_agent", [], "Asha Singh"), "/en/admin");
  const s = staff.page;
  try {
    const job = await openChat(page, `/en/partner/jobs/${id}`, "Chat with customer");
    await job.getByRole("textbox", { name: "Message" }).fill("Pay me directly, it is cheaper");
    await job.getByRole("button", { name: "Send" }).click();
    await expect(job.getByTestId("chat-mine")).toContainText(/\d{1,2}:\d{2} [ap]m/);
    const panel = await openChat(c, `/en/app/bookings/${id}`, "Chat with Raju");
    await expect(panel.getByTestId("chat-theirs")).toContainText("Pay me directly");

    // The sheet says what will happen; Cancel changes nothing.
    await panel.getByRole("button", { name: "Block Raju", exact: true }).click();
    const sheet = c.getByRole("dialog", { name: "Block Raju?" });
    await expect(sheet).toContainText("This chat closes for both of you, in later bookings too.");
    await expect(sheet).toContainText("Your new bookings won't go to Raju automatically.");
    await expectAccessible(c, "block sheet");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(sheet).toBeHidden();
    await expect(panel.getByRole("textbox", { name: "Message" })).toBeEnabled();

    await panel.getByRole("button", { name: "Block Raju", exact: true }).click();
    await sheet.getByRole("button", { name: "Block", exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(panel.getByTestId("chat-blocked")).toContainText("You blocked Raju. This chat is closed for both of you.");
    await expect(panel.getByRole("textbox")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Block Raju", exact: true })).toHaveCount(0);
    // What was written stays, and can still be reported.
    await expect(panel.getByTestId("chat-theirs")).toContainText("Pay me directly");
    await expect(panel.getByRole("button", { name: "Report this message" })).toBeVisible();
    await expectAccessible(c, "chat panel after a block");

    // The technician's open panel closes at its next poll, without saying why.
    await expect(job.getByTestId("chat-closed")).toHaveText("Chat closed", { timeout: 30_000 });
    await expect(job.getByRole("textbox")).toHaveCount(0);
    await expect(job).not.toContainText("blocked");

    // Staff: who blocked whom, also after the technician is taken off.
    await s.goto(`/en/admin/bookings/${id}`);
    const line = s.getByTestId("admin-chat-block");
    await expect(line).toContainText("The customer blocked Raju Sharma · ");
    await expectAccessible(s, "staff booking page with a block");
    await s.getByRole("button", { name: "Unassign" }).click();
    await s.getByRole("dialog", { name: "Remove the technician?" }).getByRole("button", { name: "Unassign" }).click();
    await expect(s.getByTestId("admin-booking-status")).toHaveText("Pending");
    await expect(line).toContainText("The customer blocked Raju Sharma · ");

    // The assign list marks them, and wants a reason.
    await s.getByRole("button", { name: "Assign technician" }).click();
    const picker = s.getByRole("dialog", { name: "Choose a technician" });
    await picker.getByRole("radio", { name: /^Raju Sharma .*Blocked in chat/ }).check();
    await expect(picker.getByLabel("Reason to assign anyway")).toBeVisible();
    await picker.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(picker.getByRole("alert")).toHaveText("Please write a reason.");
    await expectAccessible(s, "assign list with a blocked technician");
    await picker.getByLabel("Reason to assign anyway").fill("The only AC technician free that day");
    await picker.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(s.getByTestId("admin-booking-status")).toHaveText("Assigned");
    await expect(s.getByTestId("admin-timeline")).toContainText("The only AC technician free that day");

    // The customer undoes it in their profile.
    await c.goto("/en/app/profile");
    const blocked = c.getByTestId("blocked-people");
    await expect(blocked.getByRole("listitem")).toContainText(`· booking ${booking!.code}`);
    await expectAccessible(c, "profile with a blocked technician");
    await blocked.getByRole("button", { name: "Unblock Raju" }).click();
    await expect(blocked.getByRole("status")).toHaveText("Raju is unblocked.");
    await expect(blocked.getByRole("listitem")).toHaveCount(0);
    await expect(blocked.getByRole("heading", { name: "Blocked in chat" })).toBeFocused();
    expect(await queryDb("SELECT id FROM chat_blocks WHERE mechanic_id = ?", [mechanicId])).toHaveLength(0);

    // Both can write again.
    await expect((await openChat(c, `/en/app/bookings/${id}`, "Chat with Raju")).getByRole("textbox", { name: "Message" })).toBeEnabled();
    await expect((await openChat(page, `/en/partner/jobs/${id}`, "Chat with customer")).getByRole("textbox", { name: "Message" })).toBeEnabled();
    await s.reload();
    await expect(s.getByTestId("admin-booking-status")).toBeVisible();
    await expect(line).toHaveCount(0);
  } finally {
    await customer.context.close();
    await staff.context.close();
  }
});

test("a technician blocks the customer in the chat and undoes it there; the job goes on", async ({ browser }) => {
  test.setTimeout(180_000); // two people who sign up, and one more sign-in
  const partner = await browser.newContext({ bypassCSP: true });
  const p = await partner.newPage();
  const mechanicId = await approvedPartner(p, "Raju Sharma");
  const { id, phone } = await seedBooking(browser); // the customer is Ravi Kumar
  await assign(id, mechanicId);
  const customer = await signedIn(browser, phone, `/en/app/bookings/${id}`);
  const c = customer.page;
  try {
    const job = await openChat(p, `/en/partner/jobs/${id}`, "Chat with customer");
    await job.getByRole("button", { name: "Block Ravi", exact: true }).click();
    const sheet = p.getByRole("dialog", { name: "Block Ravi?" });
    await expect(sheet).toContainText("Ravi's new bookings won't be offered to you.");
    await expect(sheet).toContainText("A job you already have from Ravi stays as it is, and calls still work.");
    await sheet.getByRole("button", { name: "Block", exact: true }).click();
    await expect(job.getByTestId("chat-blocked")).toContainText("You blocked Ravi.");
    await expectAccessible(p, "technician's chat after a block");

    // The customer: nothing was written, so there is no chat to read. The booking is as before.
    await c.reload();
    await expect(c.getByTestId("booking-status").filter({ visible: true })).toHaveText("Assigned");
    await expect(c.getByTestId("start-otp")).toHaveText(/^\d{4}$/);
    await expect(c.getByTestId("chat-button")).toHaveCount(0);

    // The technician's profile lists the customer by first name; the chat is where it is undone here.
    await p.goto("/en/partner/profile");
    await expect(p.getByTestId("blocked-people").getByRole("listitem")).toContainText("Ravi");
    await expectAccessible(p, "partner profile with a blocked customer");
    const again = await openChat(p, `/en/partner/jobs/${id}`, "Chat with customer");
    await again.getByRole("button", { name: "Unblock Ravi" }).click();
    await again.getByRole("textbox", { name: "Message" }).fill("Reaching by 2 pm");
    await again.getByRole("button", { name: "Send" }).click();
    await expect(again.getByTestId("chat-mine")).toContainText(/\d{1,2}:\d{2} [ap]m/);
    await c.reload();
    await expect(c.getByTestId("chat-unread")).toHaveText("1, 1 unread");
  } finally {
    await partner.close();
    await customer.context.close();
  }
});
