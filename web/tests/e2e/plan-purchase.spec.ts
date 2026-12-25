import { randomUUID } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import { capturedWebhook, customerWithCheckout, opened } from "./fake-checkout";
import { customerWithAddress, loginWithTestOtp, queryDb, staffMember } from "./helpers";

/*
 * P9-T08 (06 §18.2, 08): buying an AMC plan. Staff switch a plan on (the cached lists refresh);
 * a customer buys it on their phone through (fake) Razorpay Checkout and sees the receipt; a
 * second plan is paid but only the webhook tells the server; an ops agent sells one by phone for
 * cash; the public /plans page lists them. The plans are switched off again afterwards (afterAll).
 */

test.skip(({ isMobile }) => !isMobile, "the customer buys on a phone");

const TAG = randomUUID().replace(/-/g, "").slice(-6);
const AC = `E2E AC Plan ${TAG}`;
const RO = `E2E RO Plan ${TAG}`;
const ids: string[] = [];
let manager: string | null = null;
let offered = false;

async function draftPlan(name: string, slug: string, pricePaise: number) {
  const id = randomUUID();
  await queryDb(
    "INSERT INTO plans (id, name_en, name_hi, summary_en, category_id, visits, months, price_paise, technician_pay_paise, active, sort_order) SELECT ?, ?, ?, 'Two services a year', id, 2, 12, ?, 10000, 0, 5 FROM service_categories WHERE slug = ?",
    [id, name, name, pricePaise, slug],
  );
  ids.push(id);
  return id;
}

/** The ops manager switches plans on or off in Admin → Plans (which refreshes the cached lists). */
async function setOffered(browser: Browser, phone: string, planIds: string[], on: boolean) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginWithTestOtp(page, phone);
  for (const id of planIds) {
    await page.goto(`/en/admin/plans/${id}`);
    const form = page.getByTestId("plan-form").filter({ visible: true });
    await form.getByLabel(/^Offer this plan/).setChecked(on);
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Plan saved." })).toBeVisible();
  }
  await context.close();
}

test.afterAll(async ({ browser }) => {
  test.setTimeout(90_000); // signs staff in and saves two forms
  if (ids.length === 0) return;
  // Switched off through the admin form even when the test failed, so the cached lists refresh.
  if (manager && offered) {
    try {
      await setOffered(browser, manager, ids, false);
    } catch (error) {
      console.warn("[e2e] could not switch the test plans off", error);
    }
  }
  const marks = ids.map(() => "?").join(", ");
  // P9-T09: bookings may point at the purchases (ON DELETE restrict): unlink them first.
  await queryDb(`UPDATE bookings b JOIN customer_plans cp ON cp.id = b.customer_plan_id SET b.customer_plan_id = NULL WHERE cp.plan_id IN (${marks})`, ids);
  await queryDb(`DELETE FROM customer_plans WHERE plan_id IN (${marks})`, ids);
  await queryDb(`DELETE FROM admin_audit_log WHERE target_id IN (${marks})`, ids);
  await queryDb(`DELETE FROM plans WHERE id IN (${marks})`, ids);
});

test("a customer buys plans online, staff sell one by phone, the public page lists them", async ({ page, browser }) => {
  test.slow();
  const acId = await draftPlan(AC, "ac-repair", 34_900);
  const roId = await draftPlan(RO, "ro-service", 29_900);
  manager = await staffMember("ops_manager", ["Begusarai"], "Plan Owner");
  offered = true;
  await setOffered(browser, manager, [acId, roId], true);

  // A customer with a saved address, then on a phone with Checkout.
  const phone = await customerWithAddress(page);
  const { context, page: phonePage, state } = await customerWithCheckout(browser, phone, "/en/app/plans");
  const card = phonePage.locator(`[data-plan-card="${acId}"]`);
  await expect(card).toContainText(AC);
  await expect(card).toContainText("2 visits · 12 months");
  await expect(card).toContainText("₹349 once");
  await card.getByRole("link", { name: "Buy" }).click();
  await expect(phonePage).toHaveURL(new RegExp(`/en/app/plans/buy/${acId}$`));
  const buy = phonePage.getByTestId("buy-plan").filter({ visible: true });
  await expect(buy.getByRole("radio")).toHaveCount(1);
  await expect(buy.getByRole("radio")).toBeChecked();
  await buy.getByRole("button", { name: "Pay ₹349" }).click();

  await expect(phonePage).toHaveURL(/\/en\/app\/plans\/[0-9a-f-]{36}\?bought=1$/);
  expect(await opened(phonePage)).toMatchObject({ amount: 34_900, currency: "INR", contact: `+91${phone}` });
  await expect(phonePage.getByRole("status").filter({ hasText: "Your plan is active." })).toBeVisible();
  const receipt = phonePage.getByTestId("plan-receipt").filter({ visible: true });
  await expect(receipt).toContainText(/GCP-[0-9A-F]{8}/);
  await expect(receipt).toContainText(AC);
  await expect(receipt).toContainText("2 of 2 visits left");
  await expect(receipt).toContainText("₹349");
  await expect(receipt).toContainText("Online (Razorpay)");
  const [bought] = await queryDb<{ status: string; price_paise: number }>("SELECT cp.status, cp.price_paise FROM customer_plans cp JOIN profiles p ON p.id = cp.customer_id WHERE p.phone = ? AND cp.plan_id = ?", [`+91${phone}`, acId]);
  expect(bought).toEqual({ status: "active", price_paise: 34_900 });

  // The RO plan: Razorpay takes the money but the phone never hears back; the webhook activates it.
  state.mode = "lost";
  state.paid = null; // still the AC payment otherwise
  await phonePage.goto(`/en/app/plans/buy/${roId}`);
  await phonePage.getByTestId("buy-plan").filter({ visible: true }).getByRole("button", { name: "Pay ₹299" }).click();
  await expect.poll(() => state.paid).not.toBeNull();
  const hook = capturedWebhook(state.paid!, 29_900);
  const response = await phonePage.request.post("/api/webhooks/razorpay", {
    data: hook.body,
    headers: { "content-type": "application/json", "x-razorpay-signature": hook.signature, "x-razorpay-event-id": `evt_E2ePlan${TAG}` },
  });
  expect(await response.json()).toMatchObject({ ok: true, outcome: "applied", note: "plan_paid" });
  await phonePage.goto("/en/app/plans");
  const mine = phonePage.getByTestId("my-plans").filter({ visible: true });
  await expect(mine.locator("[data-my-plan]")).toHaveCount(2);
  await expect(mine).toContainText(RO);
  await expect(mine.locator('[data-plan-state="active"]')).toHaveCount(2);
  // Both bought: nothing more to offer for this home, but the plans stay on the list.
  await context.close();

  // An ops agent sells the AC plan to another customer by phone, for cash.
  const otherContext = await browser.newContext();
  const other = await customerWithAddress(await otherContext.newPage());
  await otherContext.close();
  const [{ id: otherId }] = (await queryDb<{ id: string }>("SELECT id FROM profiles WHERE phone = ?", [`+91${other}`])) as [{ id: string }];
  const agent = await staffMember("ops_agent", ["Begusarai"], "Plan Seller");
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  await loginWithTestOtp(staff, agent);
  await staff.goto(`/en/admin/customers/${otherId}?tab=plans`);
  const sell = staff.getByTestId("sell-plan-form").filter({ visible: true });
  await sell.getByRole("combobox", { name: "Plan" }).selectOption({ label: `${AC} · ₹349` });
  await sell.getByLabel("Cash").check();
  await sell.getByRole("button", { name: "Record sale" }).click();
  await expect(staff).toHaveURL(/\?tab=plans&sold=1$/);
  await expect(staff.getByRole("status").filter({ hasText: "Plan sold. It is active now." })).toBeVisible();
  const sold = staff.getByTestId("customer-plans").filter({ visible: true });
  await expect(sold).toContainText(AC);
  await expect(sold).toContainText("Cash · by Plan Seller");
  await staffContext.close();

  // Everyone sees the plans on /plans while they are on.
  await page.goto("/en/plans");
  await expect(page.getByTestId("public-plans").filter({ visible: true })).toContainText(AC);
});
