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
const pages = [
  { href: "/en/privacy", title: "Privacy Policy" },
  { href: "/en/terms", title: "Terms of Service" },
];

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
});
beforeEach(() => vi.clearAllMocks());

describe("ConsentSheet", () => {
  it("opens as a modal with the changed pages in a new tab; Escape doesn't close it", () => {
    render(<ConsentSheet pages={pages} locale="en" t={t} />);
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
        <ConsentSheet pages={pages} locale="en" t={t} />
      </StrictMode>,
    );
    expect(screen.getByRole("dialog", { name: t.title })).toHaveAttribute("open");
  });

  it("I agree stores it; a refusal or failure says to try again", async () => {
    render(<ConsentSheet pages={pages} locale="en" t={t} />);
    const agree = screen.getByRole("button", { name: t.agree });
    await act(async () => void fireEvent.click(agree));
    expect(actions.acceptConsentAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t.failed)).toBeNull();
    actions.acceptConsentAction.mockResolvedValueOnce({ ok: false });
    await act(async () => void fireEvent.click(agree));
    expect(screen.getByText(t.failed)).toBeInTheDocument();
    actions.acceptConsentAction.mockRejectedValueOnce(new Error("offline"));
    await act(async () => void fireEvent.click(agree));
    expect(screen.getByText(t.failed)).toBeInTheDocument();
  });
});
