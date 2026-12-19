import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb, removeServiceArea, serviceAreaAt } from "./helpers";

/*
 * P4-T11 (06 §4 auto-dispatch, end to end): a customer books through the wizard; the booking is
 * offered to the nearest online technician first; Accept → the customer's page shows them assigned.
 * And when the nearest one rejects, the next nearest is asked, accepts, and the customer sees them.
 *
 * Three phones: the customer and two AC technicians, online with their location 1 km and 3 km from
 * the customer. There is no map picker before P4-T04, so the customer's saved address gets its pin
 * in MySQL before booking; everything after that is the real flow — the booking itself starts
 * dispatch, the partner app's offer poll shows the offer, the customer's status poll the result.
 * Each test uses its own random spot in a region no other test uses, so no one else is in range.
 */

test.skip(({ isMobile }) => !isMobile, "customer and technicians on phones; run once");

const KM = 1 / 111.045; // degrees of latitude per km
const POLLED = { timeout: 15_000 }; // a ~10 s poll, plus slack
const randomSpot = () => ({ latitude: 16 + Math.random() * 3, longitude: 74 + Math.random() * 4 });
const north = (spot: { latitude: number; longitude: number }, km: number) => ({ latitude: spot.latitude + km * KM, longitude: spot.longitude });

/** An approved AC technician on `page`, online, whose phone has sent its location from `spot`. */
async function onlinePartner(page: Page, name: string, spot: { latitude: number; longitude: number }) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ ...spot, accuracy: 30 });
  const id = await approvedPartner(page, name);
  await queryDb("INSERT INTO mechanic_skills (mechanic_id, category_id) SELECT ?, id FROM service_categories WHERE slug = 'ac-repair'", [id]);
  await page.goto("/en/partner");
  const toggle = page.getByRole("switch", { name: "Online" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await queryDb("SELECT 1 FROM mechanic_locations WHERE mechanic_id = ?", [id])).length, { timeout: 20_000 }).toBe(1);
  return id;
}

/** Service areas added at the random spots (P4-T05: booking needs the pin inside one). */
const areas: string[] = [];
test.afterAll(async () => {
  for (const id of areas.splice(0)) await removeServiceArea(id);
});

/** A customer on their own phone whose saved address is pinned at `spot`, inside a service area. */
async function customerAt(browser: Browser, spot: { latitude: number; longitude: number }) {
  areas.push(await serviceAreaAt(spot));
  const context = await browser.newContext({ ...devices["Pixel 7"] });
  const page = await context.newPage();
  const phone = await customerWithAddress(page);
  await queryDb("UPDATE addresses SET lat = ?, lng = ? WHERE user_id = (SELECT id FROM profiles WHERE phone = ?)", [
    spot.latitude.toFixed(6),
    spot.longitude.toFixed(6),
    `+91${phone}`,
  ]);
  return { context, page };
}

const offersOf = (bookingId: string) =>
  queryDb<{ mechanic_id: string; status: string }>("SELECT mechanic_id, status FROM booking_offers WHERE booking_id = ? ORDER BY offered_at, id", [bookingId]);
const offerDialog = (page: Page) => page.getByRole("alertdialog", { name: "New job request" });

/** Three logins, the booking wizard and a few ~10 s polls. */
const SLOW = 240_000;

test("a new booking is offered to the nearest online technician; Accept → the customer sees them assigned", async ({ page: near, browser }) => {
  test.setTimeout(SLOW);
  const spot = randomSpot();
  const farContext = await browser.newContext({ ...devices["Pixel 7"] });
  let customerContext: Awaited<ReturnType<typeof customerAt>>["context"] | undefined;
  try {
    const far = await farContext.newPage();
    const nearId = await onlinePartner(near, "Suresh Paswan", north(spot, 1));
    const farId = await onlinePartner(far, "Mahesh Ram", north(spot, 3));
    const customer = await customerAt(browser, spot);
    customerContext = customer.context;

    // Booking starts dispatch by itself: the nearer technician is asked, the other is not.
    const bookingId = await bookAc(customer.page);
    await expect(customer.page.getByTestId("booking-status")).toHaveText("Pending");
    await expect(customer.page.getByTestId("mechanic-finding")).toBeVisible();
    expect(await offersOf(bookingId)).toEqual([{ mechanic_id: nearId, status: "offered" }]);

    const dialog = offerDialog(near);
    await expect(dialog).toBeVisible(POLLED);
    await expect(dialog.getByTestId("offer-place")).toHaveText("Vishnupur, Begusarai · 1 km away");
    await expect(offerDialog(far)).toHaveCount(0);

    await dialog.getByRole("button", { name: "Accept" }).click();
    await expect(near).toHaveURL(new RegExp(`/en/partner/jobs/${bookingId}$`));

    // The customer's page follows without a reload: who is coming, their number, the start code.
    await expect(customer.page.getByTestId("booking-status")).toHaveText("Assigned", POLLED);
    await expect(customer.page.getByTestId("mechanic-name")).toHaveText("Suresh Paswan");
    await expect(customer.page.getByTestId("call-mechanic")).toBeVisible();
    await expect(customer.page.getByTestId("start-otp")).toHaveText(/^\d{4}$/);

    const [row] = await queryDb<{ status: string; mechanic_id: string }>("SELECT status, mechanic_id FROM bookings WHERE id = ?", [bookingId]);
    expect(row).toEqual({ status: "assigned", mechanic_id: nearId });
    expect(await offersOf(bookingId)).toEqual([{ mechanic_id: nearId, status: "accepted" }]);
    expect((await offersOf(bookingId)).some((o) => o.mechanic_id === farId)).toBe(false);
    await expect(offerDialog(far)).toHaveCount(0);
  } finally {
    await customerContext?.close();
    await farContext.close();
  }
});

test("the nearest technician rejects → the next nearest is asked, accepts, and the customer sees them", async ({ page: near, browser }) => {
  test.setTimeout(SLOW);
  const spot = randomSpot();
  const farContext = await browser.newContext({ ...devices["Pixel 7"] });
  let customerContext: Awaited<ReturnType<typeof customerAt>>["context"] | undefined;
  try {
    const far = await farContext.newPage();
    const nearId = await onlinePartner(near, "Suresh Paswan", north(spot, 1));
    const farId = await onlinePartner(far, "Mahesh Ram", north(spot, 3));
    const customer = await customerAt(browser, spot);
    customerContext = customer.context;
    const bookingId = await bookAc(customer.page);

    // The nearer one is asked first and says no.
    const first = offerDialog(near);
    await expect(first).toBeVisible(POLLED);
    await first.getByRole("button", { name: "Reject" }).click();
    await expect(first).toBeHidden();

    // The next round asks the other one at once; their phone shows it on its next poll.
    const second = offerDialog(far);
    await expect(second).toBeVisible(POLLED);
    await expect(second.getByTestId("offer-place")).toHaveText("Vishnupur, Begusarai · 3 km away");
    await expect(customer.page.getByTestId("booking-status")).toHaveText("Pending");
    await second.getByRole("button", { name: "Accept" }).click();
    await expect(far).toHaveURL(new RegExp(`/en/partner/jobs/${bookingId}$`));

    await expect(customer.page.getByTestId("booking-status")).toHaveText("Assigned", POLLED);
    await expect(customer.page.getByTestId("mechanic-name")).toHaveText("Mahesh Ram");

    const [row] = await queryDb<{ status: string; mechanic_id: string }>("SELECT status, mechanic_id FROM bookings WHERE id = ?", [bookingId]);
    expect(row).toEqual({ status: "assigned", mechanic_id: farId });
    expect(await offersOf(bookingId)).toEqual([
      { mechanic_id: nearId, status: "rejected" },
      { mechanic_id: farId, status: "accepted" },
    ]);
    // The one who said no is not asked again.
    await expect(offerDialog(near)).toHaveCount(0);
  } finally {
    await customerContext?.close();
    await farContext.close();
  }
});
