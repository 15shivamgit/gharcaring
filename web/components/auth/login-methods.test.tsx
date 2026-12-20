import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";

// P8-T16 (08 §1.2, ADR-038): the sign-in screen's choices — Mobile OTP (SMS / WhatsApp), Email, Google.

const api = {
  sendOtp: vi.fn(),
  sendEmailOtp: vi.fn(),
  startGoogleSignIn: vi.fn(),
};
vi.mock("@/lib/auth/client-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/client-api")>()),
  sendOtp: (...args: unknown[]) => api.sendOtp(...args),
  sendEmailOtp: (...args: unknown[]) => api.sendEmailOtp(...args),
  startGoogleSignIn: (...args: unknown[]) => api.startGoogleSignIn(...args),
}));
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), useSearchParams: () => search }));
const { LoginMethods } = await import("./login-methods");
const { PhoneForm } = await import("./phone-form");
const { EmailForm } = await import("./email-form");
const t = en.auth;
const ALL = { whatsapp: true, email: true, google: true };

const assign = vi.fn();
beforeEach(() => {
  for (const fn of [...Object.values(api), push, assign]) fn.mockReset();
  search = new URLSearchParams();
  sessionStorage.clear();
  vi.stubGlobal("location", { search: "?next=%2Fen%2Fservices%2Fac-repair", assign });
});
afterEach(() => vi.unstubAllGlobals());

const type = (label: string, value: string) => act(() => fireEvent.input(screen.getByLabelText(label), { target: { value } }));
const click = (name: string) => act(() => fireEvent.click(screen.getByRole("button", { name })));

describe("Mobile OTP", () => {
  it("SMS: a valid number → code sent, the number and method kept, on to the code step with ?next", async () => {
    api.sendOtp.mockResolvedValue({ ok: true });
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    await type(t.phoneLabel, "+91 98765 43210");
    await click(t.sendOtp);
    expect(api.sendOtp).toHaveBeenCalledWith("+919876543210", "sms");
    expect(sessionStorage.getItem("gharcare.login.phone")).toBe("+919876543210");
    expect(sessionStorage.getItem("gharcare.login.method")).toBe("sms");
    expect(push).toHaveBeenCalledWith("/en/login/verify?next=%2Fen%2Fservices%2Fac-repair");
  });

  it("WhatsApp sends on WhatsApp; a bad number never calls the server", async () => {
    api.sendOtp.mockResolvedValue({ ok: true });
    sessionStorage.setItem("gharcare.login.email", "old@b.test");
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    await click(t.whatsappOtp);
    expect(api.sendOtp).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(t.errors.invalidPhone);
    await type(t.phoneLabel, "9876543210");
    expect(screen.queryByRole("alert")).toBeNull();
    await click(t.whatsappOtp);
    expect(api.sendOtp).toHaveBeenCalledWith("+919876543210", "whatsapp");
    expect(sessionStorage.getItem("gharcare.login.method")).toBe("whatsapp");
    expect(sessionStorage.getItem("gharcare.login.email")).toBeNull();
  });

  it("a failed send says why and stays", async () => {
    api.sendOtp.mockResolvedValue({ ok: false, error: "sendFailed" });
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    await type(t.phoneLabel, "9876543210");
    await click(t.sendOtp);
    expect(screen.getByRole("alert").textContent).toContain(t.errors.sendFailed);
    expect(push).not.toHaveBeenCalled();
  });

  it("only SMS when nothing else is set up: no tabs, no WhatsApp, no Google", () => {
    render(<LoginMethods t={t} locale="en" methods={{ whatsapp: false, email: false, google: false }} />);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button", { name: t.whatsappOtp })).toBeNull();
    expect(screen.queryByRole("button", { name: t.google })).toBeNull();
  });

  it("Google without WhatsApp: Google alone under Send OTP; Enter while sending does nothing more", async () => {
    api.sendOtp.mockReturnValue(new Promise(() => {}));
    render(<LoginMethods t={t} locale="en" methods={{ whatsapp: false, email: false, google: true }} />);
    expect(screen.getByRole("button", { name: t.google })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.whatsappOtp })).toBeNull();
    await type(t.phoneLabel, "9876543210");
    const form = screen.getByLabelText(t.phoneLabel).closest("form")!;
    await act(() => fireEvent.submit(form));
    await act(() => fireEvent.submit(form));
    expect(api.sendOtp).toHaveBeenCalledTimes(1);
  });

  it("prefills the number kept from before (Change number)", () => {
    sessionStorage.setItem("gharcare.login.phone", "+919876543210");
    render(<PhoneForm t={t} locale="en" help="Custom help" />);
    expect((screen.getByLabelText(t.phoneLabel) as HTMLInputElement).value).toBe("9876543210");
    expect(screen.getByText("Custom help")).toBeTruthy();
  });
});

describe("Email", () => {
  const openEmail = () => act(() => fireEvent.click(screen.getByRole("tab", { name: t.tabEmail })));

  it("tabs switch with a click or the arrow keys; the subtitle follows", async () => {
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    expect(screen.getByRole("tab", { name: t.tabPhone }).getAttribute("aria-selected")).toBe("true");
    await act(() => fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" }));
    expect(screen.getByRole("tab", { name: t.tabEmail }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(t.loginSubtitleEmail)).toBeTruthy();
    await act(() => fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowLeft" }));
    expect(screen.getByText(t.loginSubtitle)).toBeTruthy();
    await act(() => fireEvent.keyDown(screen.getByRole("tablist"), { key: "Enter" }));
    expect(screen.getByRole("tab", { name: t.tabPhone }).getAttribute("aria-selected")).toBe("true");
  });

  it("a valid address → code sent in the screen's language, kept for the code step", async () => {
    api.sendEmailOtp.mockResolvedValue({ ok: true });
    sessionStorage.setItem("gharcare.login.phone", "+919876543210");
    render(<LoginMethods t={t} locale="hi" methods={ALL} />);
    await openEmail();
    await type(t.emailLabel, "  Rahul@Gmail.com ");
    await click(t.sendCode);
    expect(api.sendEmailOtp).toHaveBeenCalledWith("rahul@gmail.com", "hi");
    expect(sessionStorage.getItem("gharcare.login.email")).toBe("rahul@gmail.com");
    expect(sessionStorage.getItem("gharcare.login.method")).toBe("email");
    expect(sessionStorage.getItem("gharcare.login.phone")).toBeNull();
    expect(push).toHaveBeenCalledWith("/hi/login/verify?next=%2Fen%2Fservices%2Fac-repair");
  });

  it("a bad address or a failed send says so; the last address is prefilled", async () => {
    api.sendEmailOtp.mockResolvedValue({ ok: false, error: "sendEmailFailed" });
    sessionStorage.setItem("gharcare.login.email", "old@b.test");
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    await openEmail();
    expect((screen.getByLabelText(t.emailLabel) as HTMLInputElement).value).toBe("old@b.test");
    await type(t.emailLabel, "x@phone.gharcare.invalid");
    await click(t.sendCode);
    expect(api.sendEmailOtp).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(t.errors.invalidEmail);
    await type(t.emailLabel, "a@b.test");
    expect(screen.queryByRole("alert")).toBeNull();
    await click(t.sendCode);
    expect(screen.getByRole("alert").textContent).toContain(t.errors.sendEmailFailed);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Email form alone", () => {
  it("without Google: no extra row; Enter while sending does nothing more", async () => {
    api.sendEmailOtp.mockReturnValue(new Promise(() => {}));
    render(<EmailForm t={t} locale="en" />);
    expect(screen.queryByRole("button", { name: t.google })).toBeNull();
    await type(t.emailLabel, "a@b.test");
    const form = screen.getByLabelText(t.emailLabel).closest("form")!;
    await act(() => fireEvent.submit(form));
    await act(() => fireEvent.submit(form));
    expect(api.sendEmailOtp).toHaveBeenCalledTimes(1);
  });
});

describe("Google", () => {
  it("goes to Google's page; back to continue (or here on failure), ?next kept, an old ?error dropped", async () => {
    api.startGoogleSignIn.mockResolvedValue({ ok: true, url: "https://accounts.google.com/o/oauth2/v2/auth?x" });
    vi.stubGlobal("location", { search: "?next=%2Fen%2Fapp&error=access_denied", assign });
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    await click(t.google);
    expect(api.startGoogleSignIn).toHaveBeenCalledWith("/en/login/continue?next=%2Fen%2Fapp", "/en/login?next=%2Fen%2Fapp");
    expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?x");
  });

  it("can't start: says so; came back with ?error: says it didn't finish", async () => {
    api.startGoogleSignIn.mockResolvedValue({ ok: false, error: "googleFailed" });
    vi.stubGlobal("location", { search: "", assign });
    search = new URLSearchParams("error=access_denied");
    render(<LoginMethods t={t} locale="en" methods={ALL} />);
    expect(screen.getByText(t.errors.googleCancelled)).toBeTruthy();
    await click(t.google);
    expect(api.startGoogleSignIn).toHaveBeenCalledWith("/en/login/continue", "/en/login");
    expect(screen.getByText(t.errors.googleFailed)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });
});
