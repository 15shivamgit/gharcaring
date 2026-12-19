import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

// P8-T08: uncaught errors and rejections on any page are reported; listeners go with the page.

const client = vi.hoisted(() => ({ reportClientError: vi.fn() }));
vi.mock("@/lib/monitoring/client", () => client);
const { ErrorReporter } = await import("./error-reporter");

describe("ErrorReporter", () => {
  it("listens while mounted", () => {
    // The handlers are called directly: the test runner treats a dispatched error event as its own failure.
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount, container } = render(<ErrorReporter />);
    expect(container).toBeEmptyDOMElement();
    const handler = (type: string) => add.mock.calls.find((c) => c[0] === type)![1] as (e: unknown) => void;
    const error = new Error("boom");
    handler("error")({ error, message: "boom" });
    expect(client.reportClientError).toHaveBeenLastCalledWith(error, "error");
    handler("error")({ error: null, message: "Script error." });
    expect(client.reportClientError).toHaveBeenLastCalledWith("Script error.", "error");
    handler("unhandledrejection")({ reason: "nope" });
    expect(client.reportClientError).toHaveBeenLastCalledWith("nope", "rejection");
    unmount();
    expect(remove).toHaveBeenCalledWith("error", handler("error"));
    expect(remove).toHaveBeenCalledWith("unhandledrejection", handler("unhandledrejection"));
  });
});
