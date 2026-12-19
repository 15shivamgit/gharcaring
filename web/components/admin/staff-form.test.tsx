import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { staffCityOptions } from "@/lib/admin/staff";
import { StaffForm } from "./staff-form";

// AC-T17 (09 §6.8): inviting a staff member, and changing a staff member's role and cities.

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

type Result = { ok: true; id?: string } | { ok: false; code: string };
const inviteAction = vi.fn(async (_input: unknown): Promise<Result> => ({ ok: true, id: "s9" }));
const editAction = vi.fn(async (_id: string, _input: unknown): Promise<Result> => ({ ok: true }));
const t = en.admin.sf;
const cityOptions = staffCityOptions("en");
const submit = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("StaffForm", () => {
  it("invite: number, name, role (with what it may do) and cities, then the new staff page", async () => {
    render(<StaffForm mode="invite" base="/en/admin/staff" action={inviteAction} cityOptions={cityOptions} t={t} te={en.errors} />);
    expect(screen.getByText(t.roleHelp.ops_agent)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t.phone), { target: { value: "98765 43210" } });
    fireEvent.change(screen.getByLabelText(t.name), { target: { value: "Desk Agent" } });
    fireEvent.change(screen.getByLabelText(t.role), { target: { value: "field_agent" } });
    expect(screen.getByText(t.roleHelp.field_agent)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Patna"));
    fireEvent.click(screen.getByLabelText("Begusarai"));
    fireEvent.click(screen.getByLabelText("Patna"));
    await submit(t.invite);
    expect(inviteAction).toHaveBeenCalledWith({ phone: "98765 43210", fullName: "Desk Agent", staffRole: "field_agent", cities: ["Begusarai"] });
    expect(push).toHaveBeenCalledWith("/en/admin/staff/s9?invited=1");
  });

  it("invite: a refusal says why and stays", async () => {
    render(<StaffForm mode="invite" base="/en/admin/staff" action={inviteAction} cityOptions={cityOptions} t={t} te={en.errors} />);
    inviteAction.mockResolvedValueOnce({ ok: false, code: "ALREADY_STAFF" });
    fireEvent.change(screen.getByLabelText(t.phone), { target: { value: "9876543210" } });
    fireEvent.change(screen.getByLabelText(t.name), { target: { value: "Desk Agent" } });
    await submit(t.invite);
    expect(screen.getByText(en.errors.ALREADY_STAFF)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    inviteAction.mockResolvedValueOnce({ ok: true });
    await submit(t.invite);
    expect(push).toHaveBeenCalledWith("/en/admin/staff/?invited=1");
  });

  it("edit: starts from their access, saves the change and says when it applies", async () => {
    render(<StaffForm mode="edit" userId="u2" initial={{ staffRole: "finance", cities: ["Patna"] }} action={editAction} cityOptions={cityOptions} t={t} te={en.errors} />);
    expect(screen.queryByLabelText(t.phone)).toBeNull();
    expect(screen.getByLabelText(t.role)).toHaveValue("finance");
    expect(screen.getByLabelText("Patna")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Patna"));
    await submit(t.save);
    expect(editAction).toHaveBeenCalledWith("u2", { staffRole: "finance", cities: [] });
    expect(screen.getByText(t.saved)).toBeInTheDocument();
  });
});
