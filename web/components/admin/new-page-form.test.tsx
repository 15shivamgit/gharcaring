import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { NewPageForm } from "./new-page-form";

// AC-T11: "New page" — checks the address first, creates the draft, opens the editor.

type Result = { ok: true; value: { slug: string } } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ createPageAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, value: { slug: "careers" } })) }));
vi.mock("@/lib/actions/admin-cms", () => actions);
const push = vi.fn();
const router = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => (router.value ??= { push }) }));

const t = en.admin.pages;
const te = en.errors;
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(new RegExp(`^${label.replace(/[()]/g, "\\$&")}`)), { target: { value } });
const submit = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.create })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  render(<NewPageForm base="/en/admin/website/pages" t={t} te={te} />);
});

describe("NewPageForm", () => {
  it("refuses a bad or used address and a missing title before asking the server", async () => {
    await submit();
    expect(screen.getByText(t.slugRule)).toBeInTheDocument();
    fill(t.slug, "privacy");
    await submit();
    expect(screen.getByText(t.slugTaken)).toBeInTheDocument();
    fill(t.slug, "careers");
    await submit();
    expect(screen.getByText(t.titleRequired)).toBeInTheDocument();
    expect(actions.createPageAction).not.toHaveBeenCalled();
  });

  it("creates the page and opens its editor", async () => {
    fill(t.slug, " Careers ");
    fill(t.type, "legal");
    fill(t.titleEn, "Careers");
    await submit();
    expect(actions.createPageAction).toHaveBeenCalledWith({ slug: "careers", type: "legal", titleEn: "Careers" });
    expect(push).toHaveBeenCalledWith("/en/admin/website/pages/careers");
  });

  it("shows the server's answer: taken, another refusal, or no connection", async () => {
    fill(t.slug, "careers");
    fill(t.titleEn, "Careers");
    actions.createPageAction.mockResolvedValueOnce({ ok: false, code: "SLUG_TAKEN" });
    await submit();
    expect(screen.getByText(t.slugTaken)).toBeInTheDocument();
    actions.createPageAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await submit();
    expect(screen.getByText(te.FORBIDDEN)).toBeInTheDocument();
    actions.createPageAction.mockRejectedValueOnce(new Error("down"));
    await submit();
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.createPageAction.mockRejectedValueOnce(new Error("down"));
    await submit();
    expect(screen.getByText(te.network)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
