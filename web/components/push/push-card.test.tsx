import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import { pushOwner } from "@/lib/push/client";
import { ANDROID_UA, IPHONE_UA, KEY, OLD_KEY, fakeBrowser, fakeSubscription, resetFakeBrowser } from "@/tests/push-browser";
import { PushCard } from "./push-card";

// P6-T02: the "Turn on notifications" card. The browser is faked (tests/push-browser.ts).

const actions = vi.hoisted(() => ({
  savePushSubscriptionAction: vi.fn(async (..._args: unknown[]) => ({ ok: true }) as { ok: boolean; code?: string }),
  deletePushSubscriptionAction: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  sendTestPushAction: vi.fn(async (..._args: unknown[]) => ({ ok: true, result: "sent" })),
}));
vi.mock("@/lib/actions/push", () => actions);

const t = en.push;
const OLD = "https://fcm.googleapis.com/fcm/send/old";

async function show(props: Partial<Parameters<typeof PushCard>[0]> = {}) {
  const view = render(<PushCard publicKey={KEY} app="customer" userId="u1" appName="GharCare" t={t} {...props} />);
  await act(async () => undefined); // the browser checks
  return view;
}
const card = () => screen.queryByTestId("push-card");
const turnOn = () => screen.getByRole("button", { name: t.turnOn });

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  resetFakeBrowser();
  vi.useRealTimers();
});

describe("PushCard", () => {
  it("server HTML: nothing (the browser decides)", () => {
    expect(renderToString(<PushCard publicKey={KEY} app="customer" userId="u1" appName="GharCare" t={t} />)).toBe("");
  });

  it("off: asks after the tap, subscribes with our key, saves it for this app, then goes", async () => {
    const b = fakeBrowser();
    await show();
    expect(card()).toHaveTextContent(t.cardTitle);
    expect(b.requestPermission).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(turnOn()));
    expect(b.requestPermission).toHaveBeenCalledTimes(1);
    expect(b.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) });
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledWith({ ...b.state.subscription!.toJSON(), app: "customer" });
    expect(card()).toBeNull();
    expect(pushOwner.get()).toBe("u1");
  });

  it("the partner app's words, and app = partner", async () => {
    fakeBrowser();
    await show({ app: "partner", appName: "GharCare Partner" });
    expect(card()).toHaveTextContent(t.partnerCardTitle);
    await act(async () => fireEvent.click(turnOn()));
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledWith(expect.objectContaining({ app: "partner" }));
  });

  it("already on for this user: no card", async () => {
    fakeBrowser({ permission: "granted", subscription: fakeSubscription(OLD) });
    pushOwner.set("u1");
    await show();
    expect(card()).toBeNull();
  });

  it("a subscription another account turned on: this user is asked, and the same subscription moves to them", async () => {
    const b = fakeBrowser({ permission: "granted", subscription: fakeSubscription(OLD) });
    pushOwner.set("someone-else");
    await show();
    await act(async () => fireEvent.click(turnOn()));
    expect(b.pushManager.subscribe).not.toHaveBeenCalled();
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledWith(expect.objectContaining({ endpoint: OLD }));
    expect(pushOwner.get()).toBe("u1");
  });

  it("a subscription made for an old key pair is replaced", async () => {
    const old = fakeSubscription(OLD, OLD_KEY);
    const b = fakeBrowser({ permission: "granted", subscription: old });
    await show();
    await act(async () => fireEvent.click(turnOn()));
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(b.pushManager.subscribe).toHaveBeenCalled();
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledWith(expect.objectContaining({ endpoint: "https://fcm.googleapis.com/fcm/send/new-1" }));
  });

  it("blocked at the prompt: the card says how to allow it", async () => {
    fakeBrowser({ answer: "denied" });
    await show();
    await act(async () => fireEvent.click(turnOn()));
    expect(card()).toHaveAttribute("data-state", "denied");
    expect(screen.getByRole("alert")).toHaveTextContent(t.denied);
    expect(actions.savePushSubscriptionAction).not.toHaveBeenCalled();
  });

  it("the prompt closed without an answer: nothing changes", async () => {
    fakeBrowser({ answer: "default" });
    await show();
    await act(async () => fireEvent.click(turnOn()));
    expect(card()).toHaveAttribute("data-state", "off");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("saving fails, or the browser fails: 'try again', still off", async () => {
    const b = fakeBrowser();
    actions.savePushSubscriptionAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await show();
    await act(async () => fireEvent.click(turnOn()));
    expect(screen.getByRole("alert")).toHaveTextContent(t.failed);
    expect(pushOwner.get()).toBeNull();

    b.pushManager.subscribe.mockRejectedValueOnce(new Error("push service error"));
    b.state.subscription = null;
    await act(async () => fireEvent.click(turnOn()));
    expect(screen.getByRole("alert")).toHaveTextContent(t.failed);
    expect(turnOn()).toBeEnabled();
  });

  it("'Not now' hides it for 7 days", async () => {
    fakeBrowser();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-06T10:00:00Z"));
    const { unmount } = await show();
    fireEvent.click(screen.getByRole("button", { name: t.notNow }));
    expect(card()).toBeNull();
    unmount();
    vi.setSystemTime(Date.parse("2026-12-12T10:00:00Z"));
    const second = await show();
    expect(card()).toBeNull();
    second.unmount();
    vi.setSystemTime(Date.parse("2026-12-13T11:00:00Z"));
    await show();
    expect(card()).not.toBeNull();
  });

  it("storage blocked: 'Not now' still hides it", async () => {
    fakeBrowser();
    const boom = () => {
      throw new Error("blocked");
    };
    const spies = [vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom), vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom)];
    await show();
    fireEvent.click(screen.getByRole("button", { name: t.notNow }));
    expect(card()).toBeNull();
    spies.forEach((s) => s.mockRestore());
  });

  it("iPhone in Safari: the Add-to-Home-Screen hint first, no button", async () => {
    fakeBrowser({ userAgent: IPHONE_UA });
    await show({ app: "partner", appName: "GharCare Partner" });
    expect(card()).toHaveAttribute("data-state", "ios-install");
    expect(card()).toHaveTextContent(t.iosTitle);
    expect(card()).toHaveTextContent("First add GharCare Partner to your Home Screen");
    expect(screen.queryByRole("button", { name: t.turnOn })).toBeNull();
  });

  it("an Android app's browser: Open in Chrome", async () => {
    fakeBrowser({ userAgent: ANDROID_UA.replace("Pixel 7)", "Pixel 7; wv)") });
    await show();
    expect(card()).toHaveTextContent(t.inAppTitle);
    expect(screen.getByRole("link", { name: t.openInChrome }).getAttribute("href")).toMatch(/^intent:\/\/.*package=com\.android\.chrome/);
  });

  it("no card when blocked before, unsupported, or without a worker (development)", async () => {
    fakeBrowser({ permission: "denied" });
    const a = await show();
    expect(card()).toBeNull();
    a.unmount();
    resetFakeBrowser();
    vi.useFakeTimers();
    fakeBrowser({ registered: false });
    const b = await show();
    await act(() => vi.advanceTimersByTimeAsync(5000)); // no worker: given up after the wait
    expect(card()).toBeNull();
    b.unmount();
    vi.useRealTimers();
    resetFakeBrowser();
    const c = await show(); // jsdom: no service worker, no PushManager
    expect(card()).toBeNull();
    c.unmount();
  });

  it("a browser error while checking: no card", async () => {
    const b = fakeBrowser({ permission: "granted" });
    b.pushManager.getSubscription.mockRejectedValueOnce(new Error("broken"));
    await show();
    expect(card()).toBeNull();
  });
});
