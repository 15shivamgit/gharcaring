import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";

// P8-T04: setting up staff two-step sign-in — key, link, backup codes once, the first code.

const startStaffMfaAction = vi.fn();
const confirmStaffMfaAction = vi.fn();
vi.mock("@/lib/actions/staff-mfa", () => ({
  startStaffMfaAction: () => startStaffMfaAction(),
  confirmStaffMfaAction: (code: unknown) => confirmStaffMfaAction(code),
}));
const { MfaSetup } = await import("./mfa-setup");
const t = en.auth.mfa;

const CODES = Array.from({ length: 10 }, (_, i) => `abcd${i}-efgh${i}`);
const STARTED = { ok: true, key: "MFRG GZDF MZTW Q2LK", uri: "otpauth://totp/GharCare%20Admin:x?secret=MFRGGZDFMZTWQ2LK", backupCodes: CODES };
const replace = vi.fn();

beforeEach(() => {
  startStaffMfaAction.mockReset().mockResolvedValue(STARTED);
  confirmStaffMfaAction.mockReset();
  replace.mockReset();
  vi.stubGlobal("location", { search: "", replace });
});
afterEach(() => vi.unstubAllGlobals());

async function begin() {
  render(<MfaSetup t={t} locale="en" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: t.setupStart })));
}
const codeBox = () => screen.getByLabelText(t.codeLabel);
const confirmButton = () => screen.getByRole("button", { name: t.confirm });
const tickSaved = () => fireEvent.click(screen.getByRole("checkbox", { name: t.savedCheck }));
const submit = () => act(async () => fireEvent.click(confirmButton()));

describe("MfaSetup", () => {
  it("shows the key, the app link and the ten backup codes", async () => {
    await begin();
    expect(screen.getByTestId("mfa-key")).toHaveTextContent("MFRG GZDF MZTW Q2LK");
    expect(screen.getByRole("link", { name: t.openApp })).toHaveAttribute("href", STARTED.uri);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(CODES);
  });

  it("turns on only after “I have saved these” and a 6-digit code, then continues", async () => {
    confirmStaffMfaAction.mockResolvedValue({ ok: true });
    await begin();
    expect(codeBox()).toBeDisabled();
    expect(confirmButton()).toBeDisabled();
    // Enter before ticking the box: nothing is sent.
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "12345" } });
    expect(confirmButton()).toBeDisabled();
    fireEvent.change(codeBox(), { target: { value: "123456" } });
    await submit();
    expect(confirmStaffMfaAction).toHaveBeenCalledTimes(1);
    expect(confirmStaffMfaAction).toHaveBeenCalledWith("123456");
    expect(replace).toHaveBeenCalledWith("/en/login/continue");
    expect(screen.getByRole("button", { name: t.confirming })).toBeDisabled();
  });

  it("a wrong code empties the box with a message; typing clears it", async () => {
    confirmStaffMfaAction.mockResolvedValue({ ok: false, code: "MFA_CODE_INVALID" });
    await begin();
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "000000" } });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.invalidCode);
    expect(codeBox()).toHaveValue("");
    expect(codeBox()).toHaveFocus();
    fireEvent.change(codeBox(), { target: { value: "1" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a reset setup goes back to the start with a note", async () => {
    confirmStaffMfaAction.mockResolvedValue({ ok: false, code: "MFA_RESTART" });
    await begin();
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "123456" } });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.setupRestart);
    expect(screen.getByRole("button", { name: t.setupStart })).toBeEnabled();
    expect(screen.queryByTestId("mfa-key")).toBeNull();
  });

  it.each([
    [{ ok: false, code: "UNAUTHENTICATED" }, t.errors.notAllowed],
    [{ ok: false, code: "generic" }, t.errors.failed],
  ])("confirm %o says %s", async (result, text) => {
    confirmStaffMfaAction.mockResolvedValue(result);
    await begin();
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "123456" } });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
  });

  it("a failed confirm call is a generic error", async () => {
    confirmStaffMfaAction.mockRejectedValue(new Error("offline"));
    await begin();
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "123456" } });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.failed);
  });

  it.each([
    [() => startStaffMfaAction.mockResolvedValue({ ok: false, code: "NOT_ALLOWED" }), t.errors.notAllowed],
    [() => startStaffMfaAction.mockRejectedValue(new Error("offline")), t.errors.failed],
  ])("start errors are shown above the button (%#)", async (arrange, text) => {
    arrange();
    await begin();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("button", { name: t.setupStart })).toBeEnabled();
  });

  it("shows “Getting your key…” while starting", async () => {
    let finish!: (value: typeof STARTED) => void;
    startStaffMfaAction.mockReturnValue(new Promise((r) => (finish = r)));
    render(<MfaSetup t={t} locale="en" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.setupStart })));
    expect(screen.getByRole("button", { name: t.starting })).toBeDisabled();
    await act(async () => finish(STARTED));
    expect(screen.getByTestId("mfa-key")).toBeInTheDocument();
  });

  it("copies the key without spaces and the codes one per line", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await begin();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.copy })));
    expect(writeText).toHaveBeenCalledWith("MFRGGZDFMZTWQ2LK");
    expect(screen.getByRole("button", { name: t.copied })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.copyCodes })));
    expect(writeText).toHaveBeenLastCalledWith(CODES.join("\n"));
  });

  it("copy quietly does nothing without a clipboard or when it is refused", async () => {
    vi.stubGlobal("navigator", {});
    await begin();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.copy })));
    expect(screen.queryByRole("button", { name: t.copied })).toBeNull();
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.copy })));
    expect(screen.queryByRole("button", { name: t.copied })).toBeNull();
  });

  it("sends once while turning on", async () => {
    let finish!: (value: { ok: true }) => void;
    confirmStaffMfaAction.mockReturnValue(new Promise((r) => (finish = r)));
    await begin();
    tickSaved();
    fireEvent.change(codeBox(), { target: { value: "123456" } });
    await submit();
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(confirmStaffMfaAction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true }));
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
