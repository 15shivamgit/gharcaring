import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { PrivacyRequestForm } from "./privacy-request-form";

// AC-T16 (09 §6.8): logging a privacy request from a customer's or partner's page.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

type Result = { ok: true; id?: string } | { ok: false; code: string };
const action = vi.fn(async (_userId: string, _input: unknown): Promise<Result> => ({ ok: true, id: "r9" }));
const t = en.admin.pr;
const show = () => render(<PrivacyRequestForm userId="u1" base="/en/admin/privacy" action={action} t={t} te={en.errors} />);
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.log })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("PrivacyRequestForm", () => {
  it("sends type, channel and details, then opens the new request", async () => {
    show();
    expect(screen.getByText("For a request that came outside the app. It is due in 30 days.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t.type), { target: { value: "delete" } });
    fireEvent.change(screen.getByLabelText(t.channel), { target: { value: "whatsapp" } });
    fireEvent.change(screen.getByLabelText(t.details), { target: { value: "Asked on WhatsApp" } });
    await submit();
    expect(action).toHaveBeenCalledWith("u1", { type: "delete", channel: "whatsapp", details: "Asked on WhatsApp" });
    expect(push).toHaveBeenCalledWith("/en/admin/privacy/r9");
  });

  it("without an id it opens the queue; a refusal says why", async () => {
    show();
    action.mockResolvedValueOnce({ ok: true });
    await submit();
    expect(action).toHaveBeenCalledWith("u1", { type: "export", channel: "phone", details: "" });
    expect(push).toHaveBeenCalledWith("/en/admin/privacy");
    action.mockResolvedValueOnce({ ok: false, code: "NOT_FOUND" });
    await submit();
    expect(screen.getByText(en.errors.NOT_FOUND)).toBeInTheDocument();
  });
});
