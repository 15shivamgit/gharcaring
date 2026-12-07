import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ExportMenu } from "./export-menu";

// AC-T02 (09 §6.7c): export the on-screen filters; the file is saved in the browser.

const k = en.admin.kit;
const query = { status: "pending" };
let clicked: { href: string; download: string }[] = [];

beforeEach(() => {
  clicked = [];
  URL.createObjectURL = vi.fn(() => "blob:csv");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push({ href: this.href, download: this.download });
  });
});
afterEach(() => vi.restoreAllMocks());

const run = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: k.exportCsv })));

describe("ExportMenu", () => {
  it("sends the filters, saves the CSV and says how many rows", async () => {
    const action = vi.fn(async () => ({ ok: true as const, filename: "gharcare-bookings.csv", csv: "﻿code\r\n", rows: 12, capped: false }));
    render(<ExportMenu action={action} query={query} labels={k} />);
    await run();
    expect(action).toHaveBeenCalledWith(query);
    expect(clicked).toEqual([{ href: "blob:csv", download: "gharcare-bookings.csv" }]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:csv");
    expect(document.querySelector("a[download]")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("12 rows exported.");
  });

  it("at the cap it says to narrow the filters", async () => {
    render(<ExportMenu action={async () => ({ ok: true, filename: "f.csv", csv: "", rows: 10_000, capped: true })} query={query} labels={k} />);
    await run();
    expect(screen.getByRole("status")).toHaveTextContent("Only the first 10,000 rows were exported.");
  });

  it("a refused or failed export shows an error and saves nothing", async () => {
    const { unmount } = render(<ExportMenu action={async () => ({ ok: false, code: "FORBIDDEN" })} query={query} labels={k} />);
    await run();
    expect(screen.getByRole("alert")).toHaveTextContent(k.exportFailed);
    unmount();
    render(
      <ExportMenu
        action={async () => {
          throw new Error("offline");
        }}
        query={query}
        labels={k}
      />,
    );
    await run();
    expect(screen.getByRole("alert")).toHaveTextContent(k.exportFailed);
    expect(clicked).toEqual([]);
  });

  it("while preparing, the button is busy", async () => {
    let finish: (v: { ok: false; code: "generic" }) => void = () => {};
    render(<ExportMenu action={() => new Promise((resolve) => (finish = resolve))} query={query} labels={k} />);
    await run();
    expect(screen.getByRole("button", { name: k.exporting })).toBeDisabled();
    await act(async () => finish({ ok: false, code: "generic" }));
    expect(screen.getByRole("button", { name: k.exportCsv })).toBeEnabled();
  });
});
