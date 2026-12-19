import { beforeEach, describe, expect, it, vi } from "vitest";

// P8-T08: uncaught server errors become reports; Next's redirects / notFound don't.

const sentry = vi.hoisted(() => ({ sendToSentry: vi.fn(async () => "sent") }));
vi.mock("./sentry", () => sentry);
const { reportRequestError, requestErrorReport } = await import("./server");

const request = { path: "/en/app?x=1", method: "GET" };
const context = { routePath: "/[locale]/app", routeType: "render", renderSource: "react-server-components" };

beforeEach(() => vi.clearAllMocks());

describe("server errors", () => {
  it("an error becomes a report with its route", () => {
    const error = Object.assign(new TypeError("boom"), { digest: "123" });
    expect(requestErrorReport(error, request, context)).toMatchObject({
      source: "server",
      type: "TypeError",
      message: "boom",
      path: "/en/app?x=1",
      method: "GET",
      tags: { routePath: "/[locale]/app", routeType: "render", renderSource: "react-server-components", digest: "123" },
    });
    expect(requestErrorReport("odd", request, {})).toMatchObject({ type: "Error", message: "odd", tags: { digest: undefined } });
  });

  it("Next's control flow is skipped", async () => {
    for (const digest of ["NEXT_REDIRECT;replace;/en;307;", "NEXT_HTTP_ERROR_FALLBACK;404", "DYNAMIC_SERVER_USAGE"]) {
      expect(requestErrorReport(Object.assign(new Error("x"), { digest }), request, context)).toBeNull();
    }
    await reportRequestError(Object.assign(new Error("x"), { digest: "NEXT_NOT_FOUND" }), request, context);
    expect(sentry.sendToSentry).not.toHaveBeenCalled();
    await reportRequestError(new Error("real"), request, context);
    expect(sentry.sendToSentry).toHaveBeenCalledWith(expect.objectContaining({ message: "real" }));
  });
});
