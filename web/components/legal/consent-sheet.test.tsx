import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { ConsentSheet } from "./consent-sheet";

// AC-T11 (09 §7.3 "Re-consent"): the sheet over the app until the user agrees or signs out.

const actions = vi.hoisted(() => ({ acceptConsentAction: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/actions/consent", () => actions);
vi.mock("@/components/auth/sign-out-button", () => ({ SignOutButton: ({ label }: { label: string }) => <button type="button">{label}</button> }));

const t = en.consent;
const tc = en.choices;
const pages = [
  { href: "/en/privacy", title: "Privacy Policy" },
  { href: "/en/terms", title: "Terms of Service" },
];
const props = { pages, locale: "en", partner: false, choices: { marketing: false, whatsapp: false }, t, tChoices: tc };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
});
beforeEach(() => vi.clearAllMocks());

describe("ConsentSheet", () => {
  it("opens as a modal with the changed pages in a new tab; Escape doesn't close it", () => {
    render(<ConsentSheet {...props} />);
    const dialog = screen.getByRole("dialog", { name: t.title });
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByRole("link", { name: /Privacy Policy/ })).toHaveAttribute("href", "/en/privacy");
    expect(screen.getByRole("link", { name: /Terms of Service/ })).toHaveAttribute("target", "_blank");
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(screen.getByRole("button", { name: t.signOut })).toBeInTheDocument();
  });

  it("opens once when effects run twice (Strict Mode)", () => {
    render(
      <StrictMode>
        <ConsentSheet {...props} />
      </StrictMode>,
    );
    expect(screen.getByRole("dialog", { name: t.title })).toHaveAttribute("open");
  });

  it("I agree stores it; a refusal or failure says to try again", async () => {
    render(<ConsentSheet {...props} />);
    const agree = screen.getByRole("button", { name: t.agree });
    await act(async () => void fireEvent.click(agree));
    expect(actions.acceptConsentAction).toHaveBeenCalledTimes(1);
    expect(actions.acceptConsentAction).toHaveBeenCalledWith({ marketing: false, whatsapp: false });
    expect(screen.queryByText(t.failed)).toBeNull();
    actions.acceptConsentAction.mockResolvedValueOnce({ ok: false });
    await act(async () => void fireEvent.click(agree));
    expect(screen.getByText(t.failed)).toBeInTheDocument();
    actions.acceptConsentAction.mockRejectedValueOnce(new Error("offline"));
    await act(async () => void fireEvent.click(agree));
    expect(screen.getByText(t.failed)).toBeInTheDocument();
  });

  it("asks the message choices as they are now and sends what is ticked (P8-T01)", async () => {
    render(<ConsentSheet {...props} choices={{ marketing: true, whatsapp: false }} />);
    const marketing = screen.getByRole("checkbox", { name: tc.marketing });
    const whatsapp = screen.getByRole("checkbox", { name: tc.whatsappCustomer });
    expect(marketing).toBeChecked();
    expect(whatsapp).not.toBeChecked();
    fireEvent.click(marketing);
    fireEvent.click(whatsapp);
    fireEvent.submit(marketing.closest("form")!);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.agree })));
    expect(actions.acceptConsentAction).toHaveBeenCalledWith({ marketing: false, whatsapp: true });
  });

  it("asks partners only about WhatsApp job updates", () => {
    render(<ConsentSheet {...props} partner choices={{ marketing: false, whatsapp: true }} />);
    expect(screen.queryByRole("checkbox", { name: tc.marketing })).toBeNull();
    expect(screen.getByRole("checkbox", { name: tc.whatsappPartner })).toBeChecked();
    expect(screen.getByText(tc.notePartner)).toBeInTheDocument();
  });
});
