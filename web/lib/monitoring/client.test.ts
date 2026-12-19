import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_ERROR_URL, clientErrorPayload, MAX_PER_PAGE, reportClientError, resetClientReporter } from "./client";

// P8-T08: browser errors go to our own endpoint — noise skipped, at most 5 per page, each once.

const beacon = vi.fn((_url: string, _body: Blob) => true);

beforeEach(() => {
  resetClientReporter();
  vi.clearAllMocks();
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });
});

describe("clientErrorPayload", () => {
  it("an error, a string, or nothing", () => {
    const e = new TypeError("x is undefined");
    expect(clientErrorPayload(e, "error", "/en/app")).toMatchObject({ kind: "error", type: "TypeError", message: "x is undefined", path: "/en/app", stack: expect.any(String) });
    expect(clientErrorPayload("boom", "rejection", "/")).toEqual({ kind: "rejection", type: "Error", message: "boom", path: "/" });
    expect(clientErrorPayload(undefined, "rejection", "/")).toBeNull();
    const bare = new Error("no stack");
    bare.stack = undefined;
    expect(clientErrorPayload(bare, "error", "/")).toEqual({ kind: "error", type: "Error", message: "no stack", path: "/" });
  });

  it("skips noise", () => {
    expect(clientErrorPayload("Script error.", "error", "/")).toBeNull();
    expect(clientErrorPayload(new Error("ResizeObserver loop limit exceeded"), "error", "/")).toBeNull();
    expect(clientErrorPayload(new TypeError("Failed to fetch"), "rejection", "/")).toBeNull();
    const ext = new Error("x");
    ext.stack = "Error: x\n    at chrome-extension://abc/content.js:1:1";
    expect(clientErrorPayload(ext, "error", "/")).toBeNull();
  });
});

describe("reportClientError", () => {
  it("beacons each error once, at most 5 per page", async () => {
    expect(reportClientError(new Error("one"), "error")).toBe(true);
    expect(beacon).toHaveBeenCalledWith(CLIENT_ERROR_URL, expect.any(Blob));
    expect(JSON.parse(await beacon.mock.calls[0]![1].text())).toMatchObject({ message: "one", path: "/" });
    expect(reportClientError(new Error("one"), "error")).toBe(false);
    expect(reportClientError("Script error.", "error")).toBe(false);
    for (let i = 2; i <= MAX_PER_PAGE; i++) expect(reportClientError(new Error(`e${i}`), "error")).toBe(true);
    expect(reportClientError(new Error("sixth"), "error")).toBe(false);
  });

  it("falls back to fetch when the beacon is refused or missing", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    beacon.mockReturnValueOnce(false);
    expect(reportClientError(new Error("a"), "boundary")).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(CLIENT_ERROR_URL, expect.objectContaining({ method: "POST", keepalive: true }));
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => { throw new Error("blocked"); } });
    expect(reportClientError(new Error("b"), "error")).toBe(true);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined });
    fetchSpy.mockRejectedValueOnce(new Error("offline"));
    expect(reportClientError(new Error("c"), "error")).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    fetchSpy.mockRestore();
  });
});
