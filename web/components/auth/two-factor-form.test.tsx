import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";

// P8-T04: the staff code step after the phone OTP — app code or backup code, errors, the way out.

const verifyTwoFactor = vi.fn();
vi.mock("@/lib/auth/client-api", () => ({ verifyTwoFactor: (...args: unknown[]) => verifyTwoFactor(...args) }));
const { TwoFactorForm } = await import("./two-factor-form");
const t = en.auth.mfa;

const replace = vi.fn();
beforeEach(() => {
  verifyTwoFactor.mockReset();
  replace.mockReset();
  vi.stubGlobal("location", { search: "?next=%2Fen%2Fadmin%2Fbookings", replace });
});
afterEach(() => vi.unstubAllGlobals());

const codeBox = () => screen.getByLabelText(t.codeLabel);
const typeCode = (value: string) => act(() => fireEvent.change(codeBox(), { target: { value } }));
const form = () => document.querySelector("form")!;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("TwoFactorForm", () => {
  it("sends a full app code and continues the sign-in, keeping ?next", async () => {
    verifyTwoFactor.mockResolvedValue({ ok: true });
    render(<TwoFactorForm t={t} locale="en" />);
    expect(screen.getByRole("button", { name: t.verify })).toBeDisabled();
    await typeCode("123456");
    expect(verifyTwoFactor).toHaveBeenCalledWith("totp", "123456");
    expect(replace).toHaveBeenCalledWith("/en/login/continue?next=%2Fen%2Fadmin%2Fbookings");
    expect(screen.getByRole("button", { name: t.signingIn })).toBeDisabled();
  });

  it("a wrong code empties the box and says so; typing again clears the message", async () => {
    verifyTwoFactor.mockResolvedValue({ ok: false, error: "invalidCode" });
    render(<TwoFactorForm t={t} locale="en" />);
    await typeCode("000000");
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.invalidCode);
    expect(codeBox()).toHaveValue("");
    expect(codeBox()).toHaveFocus();
    await typeCode("1");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("network and rate-limit errors keep the code for another try", async () => {
    verifyTwoFactor.mockResolvedValue({ ok: false, error: "network" });
    render(<TwoFactorForm t={t} locale="en" />);
    await typeCode("123456");
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.network);
    expect(codeBox()).toHaveValue("123456");
    verifyTwoFactor.mockResolvedValue({ ok: true });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.verify })));
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it.each(["restart", "locked"] as const)("%s: the challenge is over, only “Sign in again” is left", async (error) => {
    verifyTwoFactor.mockResolvedValue({ ok: false, error });
    render(<TwoFactorForm t={t} locale="en" />);
    await typeCode("123456");
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors[error]);
    expect(screen.getByRole("link", { name: t.startAgain })).toHaveAttribute("href", "/en/login");
    expect(screen.queryByRole("button", { name: t.useBackup })).toBeNull();
    expect(codeBox()).toBeDisabled();
    // A stray submit (Enter) does nothing, and typing doesn't hide why.
    await act(async () => fireEvent.submit(form()));
    expect(verifyTwoFactor).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("uses a backup code instead; a wrong one keeps the text; switching back clears the error", async () => {
    verifyTwoFactor.mockResolvedValue({ ok: false, error: "invalidCode" });
    render(<TwoFactorForm t={t} locale="hi" />);
    fireEvent.click(screen.getByRole("button", { name: t.useBackup }));
    const box = screen.getByLabelText(t.backupLabel);
    expect(box).toHaveAccessibleDescription(t.backupHelp);
    fireEvent.change(box, { target: { value: "short" } });
    expect(screen.getByRole("button", { name: t.verify })).toBeDisabled();
    // Enter with a code that can't be one: nothing is sent.
    await act(async () => fireEvent.submit(form()));
    expect(verifyTwoFactor).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "AbC12-dEf34" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.verify })));
    expect(verifyTwoFactor).toHaveBeenCalledWith("backup", "AbC12-dEf34");
    expect(screen.getByRole("alert")).toHaveTextContent(t.errors.invalidCode);
    expect(box).toHaveValue("AbC12-dEf34");
    expect(box).toHaveFocus();
    fireEvent.change(box, { target: { value: "AbC12-dEf35" } });
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.verify })));
    fireEvent.click(screen.getByRole("button", { name: t.useApp }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(codeBox()).toBeInTheDocument();
    verifyTwoFactor.mockResolvedValue({ ok: true });
    await typeCode("654321");
    expect(replace).toHaveBeenCalledWith("/hi/login/continue?next=%2Fen%2Fadmin%2Fbookings");
  });

  it("sends once while a check is running", async () => {
    const pending = deferred<{ ok: true }>();
    verifyTwoFactor.mockReturnValue(pending.promise);
    render(<TwoFactorForm t={t} locale="en" />);
    await typeCode("123456");
    expect(screen.getByRole("button", { name: t.verifying })).toBeDisabled();
    await act(async () => fireEvent.submit(form()));
    expect(verifyTwoFactor).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve({ ok: true }));
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
