import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { pushOwner } from "@/lib/push/client";
import { usePush } from "@/lib/hooks/use-push";
import { ANDROID_UA, IPHONE_UA, KEY, fakeBrowser, fakeSubscription, resetFakeBrowser } from "@/tests/push-browser";
import { PushSettings } from "./push-settings";
import { PushSync } from "./push-sync";

// P6-T02: the profile's Notifications section, the per-visit sync, and the hook's guards.

const actions = vi.hoisted(() => ({
  savePushSubscriptionAction: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  deletePushSubscriptionAction: vi.fn(async (..._args: unknown[]) => ({ ok: true })),
  sendTestPushAction: vi.fn(async (..._args: unknown[]) => ({ ok: true, result: "sent" }) as { ok: true; result: string } | { ok: false; code: string }),
}));
vi.mock("@/lib/actions/push", () => actions);

const t = en.push;
const EP = "https://fcm.googleapis.com/fcm/send/mine";

async function show(app: "customer" | "partner" = "customer") {
  const view = render(<PushSettings publicKey={KEY} app={app} userId="u1" appName={app === "partner" ? "GharCare Partner" : "GharCare"} t={t} />);
  await act(async () => undefined);
  return view;
}
const section = () => screen.getByTestId("push-settings");
const toggle = () => screen.getByRole("switch", { name: new RegExp(t.switchLabel) });
function on() {
  const sub = fakeSubscription(EP);
  const b = fakeBrowser({ permission: "granted", subscription: sub });
  pushOwner.set("u1");
  return { ...b, sub };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => resetFakeBrowser());

describe("PushSettings", () => {
  it("off → on with the switch; then the test notification is sent", async () => {
    fakeBrowser();
    await show();
    expect(toggle()).toHaveAttribute("aria-checked", "false");
    expect(section()).toHaveTextContent(t.offHelp);
    expect(screen.queryByTestId("push-test")).toBeNull();
    await act(async () => fireEvent.click(toggle()));
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    expect(section()).toHaveTextContent(t.onHelp);
    await act(async () => fireEvent.click(screen.getByTestId("push-test")));
    expect(actions.sendTestPushAction).toHaveBeenCalledWith("https://fcm.googleapis.com/fcm/send/new-1");
    expect(screen.getByTestId("push-test-result")).toHaveTextContent(t.testSent);
  });

  it("with an intro (the admin dashboard): says what it alerts about", async () => {
    fakeBrowser();
    render(<PushSettings publicKey={KEY} app="customer" userId="u1" appName="GharCare" t={t} intro={en.admin.dash.alertsIntro} />);
    await act(async () => undefined);
    expect(section()).toHaveTextContent(en.admin.dash.alertsIntro);
  });

  it("on → off: the server row and the browser subscription both go", async () => {
    const { sub } = on();
    await show();
    expect(toggle()).toHaveAttribute("aria-checked", "true");
    await act(async () => fireEvent.click(toggle()));
    expect(actions.deletePushSubscriptionAction).toHaveBeenCalledWith(EP);
    expect(sub.unsubscribe).toHaveBeenCalled();
    expect(pushOwner.get()).toBeNull();
    expect(toggle()).toHaveAttribute("aria-checked", "false");
  });

  it("turning off when the browser lost it already, or when it fails", async () => {
    const b = on();
    await show();
    b.state.subscription = null;
    await act(async () => fireEvent.click(toggle()));
    expect(actions.deletePushSubscriptionAction).not.toHaveBeenCalled();
    expect(toggle()).toHaveAttribute("aria-checked", "false");

    resetFakeBrowser();
    const c = on();
    c.sub.unsubscribe.mockRejectedValueOnce(new Error("nope"));
    const { unmount } = render(<PushSettings publicKey={KEY} app="customer" userId="u1" appName="GharCare" t={t} />);
    await act(async () => undefined);
    const second = screen.getAllByRole("switch")[1]!;
    await act(async () => fireEvent.click(second));
    expect(screen.getByRole("alert")).toHaveTextContent(t.failed);
    unmount();
  });

  it.each([
    [{ ok: true, result: "too_soon" }, t.testTooSoon, "true"],
    [{ ok: true, result: "failed" }, t.testFailed, "true"],
    [{ ok: true, result: "unavailable" }, t.testFailed, "true"],
    [{ ok: false, code: "generic" }, t.testFailed, "true"],
    [{ ok: true, result: "gone" }, t.testGone, "false"],
    [{ ok: false, code: "NOT_FOUND" }, t.testGone, "false"],
  ] as const)("test answer %j → its message (switch on = %s)", async (answer, text, checked) => {
    const { sub } = on();
    actions.sendTestPushAction.mockResolvedValueOnce(answer as never);
    await show();
    await act(async () => fireEvent.click(screen.getByTestId("push-test")));
    if (checked === "true") expect(screen.getByTestId("push-test-result")).toHaveTextContent(text);
    expect(toggle()).toHaveAttribute("aria-checked", checked);
    if (checked === "false") expect(sub.unsubscribe).toHaveBeenCalled();
  });

  it("test with no subscription left in the browser: gone", async () => {
    const b = on();
    await show();
    b.state.subscription = null;
    await act(async () => fireEvent.click(screen.getByTestId("push-test")));
    expect(actions.sendTestPushAction).not.toHaveBeenCalled();
    expect(toggle()).toHaveAttribute("aria-checked", "false");
  });

  it.each([
    ["blocked", { permission: "denied" as NotificationPermission }, t.denied],
    ["no service worker", { registered: false }, t.unsupported],
    ["iPhone Safari", { userAgent: IPHONE_UA }, "First add GharCare to your Home Screen"],
  ])("%s: no switch, says why", async (_name, browser, text) => {
    vi.useFakeTimers();
    try {
      fakeBrowser(browser);
      await show();
      await act(() => vi.advanceTimersByTimeAsync(5000)); // no worker: given up after the wait
      expect(screen.queryByRole("switch")).toBeNull();
      expect(section()).toHaveTextContent(text);
    } finally {
      vi.useRealTimers();
    }
  });

  it("an Android app's browser: Open in Chrome", async () => {
    fakeBrowser({ userAgent: ANDROID_UA.replace("Pixel 7)", "Pixel 7; wv)") });
    await show("partner");
    expect(section()).toHaveTextContent("Open GharCare Partner in Chrome");
    expect(screen.getByRole("link", { name: t.openInChrome })).toBeInTheDocument();
  });
});

describe("PushSync", () => {
  it("on: re-saves once per visit (tab session)", async () => {
    const { sub } = on();
    const first = render(<PushSync publicKey={KEY} app="partner" userId="u1" />);
    await act(async () => undefined);
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledWith({ ...sub.toJSON(), app: "partner" });
    first.unmount();
    render(<PushSync publicKey={KEY} app="partner" userId="u1" />);
    await act(async () => undefined);
    expect(actions.savePushSubscriptionAction).toHaveBeenCalledTimes(1);
  });

  it("off, or turned on by another account: nothing saved", async () => {
    fakeBrowser({ permission: "granted", subscription: fakeSubscription(EP) });
    pushOwner.set("someone-else");
    render(<PushSync publicKey={KEY} app="customer" userId="u1" />);
    await act(async () => undefined);
    expect(actions.savePushSubscriptionAction).not.toHaveBeenCalled();
  });
});

describe("usePush before the service worker is ready (P8-T06)", () => {
  it("no permission yet: off at once; a tap waits for the worker, then subscribes", async () => {
    const b = fakeBrowser();
    let install!: () => void;
    const installed = new Promise<void>((r) => (install = r));
    b.getRegistration.mockImplementation(async () => {
      await installed;
      return b.registration;
    });
    const { result } = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    expect(result.current.view).toBe("off");
    expect(b.pushManager.getSubscription).not.toHaveBeenCalled();

    let tapped!: Promise<void>;
    act(() => {
      tapped = result.current.turnOn();
    });
    await act(async () => undefined);
    expect(b.requestPermission).toHaveBeenCalledTimes(1); // inside the tap, before any wait
    expect(b.pushManager.subscribe).not.toHaveBeenCalled();
    await act(async () => {
      install();
      await tapped;
    });
    expect(b.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(result.current.view).toBe("on");
  });

  it("a tap when the worker never comes: failed", async () => {
    vi.useFakeTimers();
    const b = fakeBrowser({ registered: false });
    const { result } = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    expect(result.current.view).toBe("off");
    let tapped!: Promise<void>;
    act(() => {
      tapped = result.current.turnOn();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
      await tapped;
    });
    expect(b.pushManager.subscribe).not.toHaveBeenCalled();
    expect(result.current.problem).toBe("failed");
    expect(result.current.view).toBe("unsupported");
    vi.useRealTimers();
  });
});

describe("usePush guards", () => {
  it("turn on/off do nothing before there is a worker", async () => {
    const b = fakeBrowser({ userAgent: IPHONE_UA });
    const { result } = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    await act(() => result.current.turnOn());
    await act(() => result.current.turnOff());
    expect(b.requestPermission).not.toHaveBeenCalled();
    expect(result.current.view).toBe("ios-install");
  });

  it("a browser error while checking: unsupported", async () => {
    const b = fakeBrowser({ permission: "granted" });
    b.pushManager.getSubscription.mockImplementationOnce(async () => {
      throw new Error("broken");
    });
    const { result } = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    expect(result.current.view).toBe("unsupported");
  });

  it("a dead subscription the browser can't drop either: still off", async () => {
    const { sub } = on();
    sub.unsubscribe.mockRejectedValueOnce(new Error("nope"));
    actions.sendTestPushAction.mockResolvedValueOnce({ ok: true, result: "gone" });
    const { result } = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    let answer: string | undefined;
    await act(async () => {
      answer = await result.current.sendTest();
    });
    expect(answer).toBe("gone");
    expect(result.current.view).toBe("off");
  });

  it("leaving while the browser answers: no late updates", async () => {
    let release!: () => void;
    const b = fakeBrowser({ permission: "granted" });
    const gate = new Promise<void>((r) => (release = r));
    b.getRegistration.mockImplementationOnce(async () => {
      await gate;
      return b.registration;
    });
    const early = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    early.unmount();
    release();
    await act(async () => undefined);
    expect(b.pushManager.getSubscription).not.toHaveBeenCalled();

    let answer!: (v: null) => void;
    b.pushManager.getSubscription.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const late = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    late.unmount();
    answer(null);
    await act(async () => undefined);
    expect(late.result.current.view).toBe("loading");

    let fail!: (error: Error) => void;
    b.pushManager.getSubscription.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const failing = renderHook(() => usePush({ publicKey: KEY, app: "customer", userId: "u1" }));
    await act(async () => undefined);
    failing.unmount();
    fail(new Error("broken"));
    await act(async () => undefined);
    expect(failing.result.current.view).toBe("loading");
  });
});
