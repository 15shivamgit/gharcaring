import { describe, expect, it, vi } from "vitest";
import { pushMessage } from "./message";
import { handleNotificationClick, handlePush, type SwScope } from "./sw-handlers";

// P6-T02: the service worker's push and notificationclick handlers.

const O = "https://gharcare.example";

function client(url: string, { navigates = true } = {}) {
  return { url, focus: vi.fn(async () => undefined), navigate: vi.fn(async () => (navigates ? {} : null)) };
}

function scope(windows: ReturnType<typeof client>[] = []) {
  const s = {
    location: { origin: O },
    registration: { showNotification: vi.fn(async () => undefined) },
    clients: { matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => null) },
  };
  return s satisfies SwScope;
}

async function push(s: SwScope, data: unknown, extra: { notification?: unknown; raw?: () => unknown } = {}) {
  const waits: Promise<unknown>[] = [];
  handlePush(s, {
    data: data === undefined ? null : { json: extra.raw ?? (() => data) },
    waitUntil: (p) => waits.push(p),
    ...(extra.notification ? { notification: extra.notification } : {}),
  });
  await Promise.all(waits);
  return waits.length;
}

async function click(s: SwScope, data: unknown) {
  const close = vi.fn();
  const waits: Promise<unknown>[] = [];
  handleNotificationClick(s, { notification: { close, data }, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  expect(close).toHaveBeenCalled();
}

describe("push", () => {
  it("shows our message", async () => {
    const s = scope();
    await push(s, pushMessage({ title: "Booking confirmed", body: "AC repair · Tomorrow", navigate: `${O}/en/app/bookings/b1`, lang: "en" }));
    expect(s.registration.showNotification).toHaveBeenCalledWith("Booking confirmed", expect.objectContaining({ body: "AC repair · Tomorrow", data: { url: `${O}/en/app/bookings/b1` } }));
  });

  it("no data, or not JSON: still a notification (the browser requires one)", async () => {
    const s = scope();
    await push(s, undefined);
    await push(s, null, { raw: () => JSON.parse("not json") });
    expect(s.registration.showNotification).toHaveBeenCalledTimes(2);
    expect(s.registration.showNotification).toHaveBeenLastCalledWith("GharCare", expect.objectContaining({ data: { url: `${O}/` } }));
  });

  it("a browser showing the declarative notification itself: nothing to do", async () => {
    const s = scope();
    expect(await push(s, pushMessage({ title: "x", body: "", navigate: O }), { notification: { title: "x" } })).toBe(0);
    expect(s.registration.showNotification).not.toHaveBeenCalled();
  });
});

describe("notificationclick", () => {
  it("the page is already open: focus it", async () => {
    const page = client(`${O}/en/app/bookings/b1`);
    const s = scope([client(`${O}/en/app`), page]);
    await click(s, { url: `${O}/en/app/bookings/b1` });
    expect(page.focus).toHaveBeenCalled();
    expect(s.clients.openWindow).not.toHaveBeenCalled();
  });

  it("the app is open elsewhere: focus it and go to the page", async () => {
    const app = client(`${O}/en/app`);
    const s = scope([app]);
    await click(s, { url: `${O}/en/app/bookings/b1` });
    expect(app.focus).toHaveBeenCalled();
    expect(app.navigate).toHaveBeenCalledWith(`${O}/en/app/bookings/b1`);
    expect(s.clients.openWindow).not.toHaveBeenCalled();
  });

  it("a window it can't move (or that fails): open a new one", async () => {
    const stuck = client(`${O}/en`, { navigates: false });
    const s = scope([stuck]);
    await click(s, { url: `${O}/en/app` });
    expect(s.clients.openWindow).toHaveBeenCalledWith(`${O}/en/app`);

    const broken = client(`${O}/en`);
    broken.focus.mockRejectedValueOnce(new Error("not allowed"));
    const s2 = scope([broken]);
    await click(s2, { url: `${O}/en/app` });
    expect(s2.clients.openWindow).toHaveBeenCalledWith(`${O}/en/app`);
  });

  it("nothing open: open the page; never another site", async () => {
    const s = scope();
    await click(s, { url: "https://evil.example/" });
    expect(s.clients.openWindow).toHaveBeenCalledWith(`${O}/`);
    await click(s, { url: "javascript:alert(1)" });
    expect(s.clients.openWindow).toHaveBeenLastCalledWith(`${O}/`);
    await click(s, null);
    expect(s.clients.openWindow).toHaveBeenLastCalledWith(`${O}/`);
  });
});
