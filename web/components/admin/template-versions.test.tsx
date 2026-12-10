import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { TemplateVersions, type VersionItem } from "./template-versions";

// AC-T08 (09 §6.6): the version list — Restore and "Back to default".

type Result = { ok: true } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  restoreTemplateAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  resetTemplateAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-comms", () => actions);

const t = en.admin.comms;
const at = new Date("2026-12-10T06:30:00Z");
const v = (version: number, extra: Partial<VersionItem> = {}): VersionItem => ({
  id: `v${version}`,
  version,
  isActive: false,
  titleEn: `Title ${version}`,
  bodyEn: `Body ${version}`,
  note: null,
  by: "Asha Sinha",
  createdAt: at,
  ...extra,
});
const show = (versions: VersionItem[]) => render(<TemplateVersions type="journey_started" versions={versions} locale="en" t={t} te={en.errors} />);
const click = (name: string | RegExp, scope: HTMLElement = document.body) => act(async () => void fireEvent.click(within(scope).getByRole("button", { name })));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => vi.clearAllMocks());

describe("TemplateVersions", () => {
  it("no versions: the default is in use, nothing to reset", () => {
    show([]);
    expect(screen.getByText(t.noVersions)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t.reset })).toBeNull();
  });

  it("lists who, when and the note; restores an old one", async () => {
    show([v(2, { isActive: true, note: "Shorter" }), v(1, { by: null })]);
    const [active, old] = screen.getAllByRole("listitem");
    expect(active).toHaveTextContent("v2");
    expect(active).toHaveTextContent(t.inUse);
    expect(active).toHaveTextContent("Asha Sinha · 10 Dec");
    expect(active).toHaveTextContent("· Shorter");
    expect(within(active!).queryByRole("button")).toBeNull();
    expect(old).toHaveTextContent(`${t.someone} · 10 Dec`);
    await click(t.restore, old);
    expect(actions.restoreTemplateAction).toHaveBeenCalledWith("journey_started", "v1");
    expect(screen.getByRole("status")).toHaveTextContent(t.restored);
    actions.restoreTemplateAction.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await click(t.restore, old);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.NOT_FOUND);
  });

  it("back to default asks first; Cancel keeps it; a refusal shows in the dialog", async () => {
    show([v(1, { isActive: true })]);
    await click(t.reset);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(t.resetBody);
    await click(t.cancel, dialog);
    expect(actions.resetTemplateAction).not.toHaveBeenCalled();
    await click(t.reset);
    actions.resetTemplateAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await click(t.resetConfirm, dialog);
    expect(within(dialog).getByRole("alert")).toHaveTextContent(en.errors.FORBIDDEN);
    await click(t.resetConfirm, dialog);
    expect(actions.resetTemplateAction).toHaveBeenLastCalledWith("journey_started");
    expect(screen.getByRole("status")).toHaveTextContent(t.resetDone);
  });

  it("shows a spinner on the version being restored", async () => {
    let finish: (r: Result) => void = () => {};
    actions.restoreTemplateAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    show([v(2, { isActive: true }), v(1)]);
    await click(t.restore);
    expect(screen.getByRole("button", { name: t.restore })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.restore }).querySelector("svg")).not.toBeNull();
    await act(async () => finish({ ok: true }));
  });
});
