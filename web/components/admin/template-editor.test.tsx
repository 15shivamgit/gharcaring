import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { TemplateEditor } from "./template-editor";

// AC-T08 (09 §6.6): the template editor — chips at the cursor, live preview, save and test.

type Result = { ok: true; result?: string } | { ok: false; code: string; detail?: string };
const actions = vi.hoisted(() => ({
  saveTemplateAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
  testTemplateAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, result: "sent" })),
}));
vi.mock("@/lib/actions/admin-comms", () => actions);

const t = en.admin.comms;
const initial = { titleEn: "Technician is on the way", titleHi: "टेक्नीशियन रास्ते में हैं", bodyEn: "{name} is on the way.", bodyHi: "{name} रास्ते में हैं।" };
const previewMessages = { en: { notifications: en.notifications, slots: en.slots }, hi: { notifications: hi.notifications, slots: hi.slots } };
const ui = (props: Partial<Parameters<typeof TemplateEditor>[0]> = {}) => (
  <TemplateEditor type="journey_started" initial={initial} allowed={["name", "code"]} previewMessages={previewMessages} t={t} te={en.errors} {...props} />
);
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLTextAreaElement;
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const titleEn = () => field(`${t.titleLabel} (${t.english})`);
const bodyHi = () => field(`${t.bodyLabel} (${t.hindi})`);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  // After React has rendered the new value, as in a browser.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
});

describe("TemplateEditor", () => {
  it("previews both languages with sample values, live", () => {
    render(ui());
    expect(screen.getByTestId("preview-en")).toHaveTextContent("Suresh Paswan is on the way.");
    expect(screen.getByTestId("preview-hi")).toHaveTextContent("Suresh Paswan रास्ते में हैं।");
    fireEvent.change(titleEn(), { target: { value: "Coming: {code}" } });
    expect(screen.getByTestId("preview-en")).toHaveTextContent("Coming: GC2612-00042");
    expect(screen.getByText("14/80")).toBeInTheDocument();
  });

  it("a chip goes in at the cursor of the last field used", async () => {
    render(ui());
    const body = bodyHi();
    fireEvent.focus(body);
    body.setSelectionRange(0, 0);
    const chip = screen.getByRole("button", { name: "{code}" });
    // Pressing the chip doesn't take the focus (and the cursor) from the field.
    expect(fireEvent.mouseDown(chip)).toBe(false);
    fireEvent.click(chip);
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    expect(body.value).toBe("{code}{name} रास्ते में हैं।");
    expect(document.activeElement).toBe(body);
    expect(body.selectionStart).toBe(6);
  });

  it("without variables says so", () => {
    render(ui({ allowed: [] }));
    expect(screen.getByText(t.noVariables)).toBeInTheDocument();
  });

  it("an unknown variable is named and blocks Save and the test", () => {
    render(ui());
    fireEvent.change(bodyHi(), { target: { value: "{foo} {name}" } });
    expect(screen.getByRole("alert")).toHaveTextContent("can't fill {foo}");
    expect(screen.getByRole("button", { name: t.save })).toBeDisabled();
    expect(screen.getByRole("button", { name: t.sendTest })).toBeDisabled();
  });

  it("saves the draft with the note; an empty field is caught first", async () => {
    render(ui());
    fireEvent.change(titleEn(), { target: { value: "  " } });
    await click(t.save);
    expect(screen.getByRole("alert")).toHaveTextContent(t.fillAll);
    expect(actions.saveTemplateAction).not.toHaveBeenCalled();
    fireEvent.change(titleEn(), { target: { value: "{name} is coming" } });
    fireEvent.change(screen.getByLabelText(t.note), { target: { value: "Shorter" } });
    await click(t.save);
    expect(actions.saveTemplateAction).toHaveBeenCalledWith("journey_started", { ...initial, titleEn: "{name} is coming", note: "Shorter" });
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
    expect(screen.getByLabelText(t.note)).toHaveValue("");
  });

  it("a refused save shows the server's reason", async () => {
    render(ui());
    actions.saveTemplateAction.mockResolvedValueOnce({ ok: false, code: "TEMPLATE_UNKNOWN_VARIABLE", detail: "{amount}" });
    await click(t.save);
    expect(screen.getByRole("alert")).toHaveTextContent("can't fill {amount}");
    actions.saveTemplateAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await click(t.save);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.FORBIDDEN);
  });

  it("send test answers sent / no phone / push off / refused", async () => {
    render(ui());
    await click(t.sendTest);
    expect(actions.testTemplateAction).toHaveBeenCalledWith("journey_started", initial);
    expect(screen.getByRole("status")).toHaveTextContent(t.test.sent);
    actions.testTemplateAction.mockResolvedValueOnce({ ok: true, result: "no_phone" });
    await click(t.sendTest);
    expect(screen.getByRole("alert")).toHaveTextContent(t.test.no_phone);
    actions.testTemplateAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await click(t.sendTest);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.VALIDATION);
  });

  it("a call that throws: offline or generic", async () => {
    render(ui());
    actions.saveTemplateAction.mockRejectedValueOnce(new Error("down"));
    await click(t.save);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.testTemplateAction.mockRejectedValueOnce(new Error("down"));
    await click(t.sendTest);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
  });

  it("starts again from a restored text", () => {
    const view = render(ui());
    fireEvent.change(titleEn(), { target: { value: "typed" } });
    view.rerender(ui());
    expect(titleEn()).toHaveValue("typed");
    view.rerender(ui({ initial: { ...initial, titleEn: "Restored" } }));
    expect(titleEn()).toHaveValue("Restored");
  });
});
