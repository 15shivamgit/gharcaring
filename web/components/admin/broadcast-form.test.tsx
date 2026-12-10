import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { BroadcastForm } from "./broadcast-form";

// AC-T08 (09 §6.6): the new-broadcast form — audience, estimate, both languages, link, time.

type Result = { ok: true } | { ok: false; code: string };
type Estimate = { ok: true; count: number | null } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  estimateBroadcastAction: vi.fn(async (..._args: unknown[]): Promise<Estimate> => ({ ok: true, count: 12 })),
  createBroadcastAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })),
}));
vi.mock("@/lib/actions/admin-comms", () => actions);
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const t = en.admin.comms;
const BASE = "/en/admin/communication/broadcasts";
const SKILLS = [
  { id: "s-ac", name: "AC Repair" },
  { id: "s-fridge", name: "Fridge Repair" },
];
const show = (props: Partial<Parameters<typeof BroadcastForm>[0]> = {}) =>
  render(<BroadcastForm base={BASE} cities={["Begusarai", "Patna"]} scoped={false} skills={SKILLS} t={t} te={en.errors} {...props} />);
const wait = (ms = 350) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const estimate = () => screen.getByTestId("broadcast-estimate");
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const fields = () => screen.getAllByRole("textbox");

function fillTexts() {
  const [titleEn, bodyEn, titleHi, bodyHi] = fields();
  fireEvent.change(titleEn!, { target: { value: "Training on Sunday" } });
  fireEvent.change(bodyEn!, { target: { value: "Come at 10 am." } });
  fireEvent.change(titleHi!, { target: { value: "रविवार को ट्रेनिंग" } });
  fireEvent.change(bodyHi!, { target: { value: "सुबह 10 बजे आएँ।" } });
}
const texts = { titleEn: "Training on Sunday", bodyEn: "Come at 10 am.", titleHi: "रविवार को ट्रेनिंग", bodyHi: "सुबह 10 बजे आएँ।" };

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("BroadcastForm", () => {
  it("counts the audience as it changes: partners by city and skill, then customers", async () => {
    show();
    expect(estimate()).toHaveTextContent(t.estimating);
    await wait();
    expect(actions.estimateBroadcastAction).toHaveBeenLastCalledWith({ to: "partners", cities: [], skills: [] });
    expect(estimate()).toHaveTextContent("Reaches about 12");
    fireEvent.click(screen.getByRole("checkbox", { name: "Begusarai" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "AC Repair" }));
    expect(estimate()).toHaveTextContent(t.estimating);
    await wait();
    expect(actions.estimateBroadcastAction).toHaveBeenLastCalledWith({ to: "partners", cities: ["Begusarai"], skills: ["s-ac"] });
    fireEvent.click(screen.getByRole("checkbox", { name: "AC Repair" }));
    fireEvent.click(screen.getByRole("radio", { name: t.toCustomers }));
    expect(screen.queryByRole("checkbox", { name: "AC Repair" })).toBeNull();
    actions.estimateBroadcastAction.mockResolvedValueOnce({ ok: false, code: "FORBIDDEN" });
    await wait();
    expect(actions.estimateBroadcastAction).toHaveBeenLastCalledWith({ to: "customers", cities: ["Begusarai"], skills: [] });
    expect(estimate()).toHaveTextContent(t.estimateNone);
    actions.estimateBroadcastAction.mockRejectedValueOnce(new Error("down"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Patna" }));
    await wait();
    expect(estimate()).toHaveTextContent(t.estimateNone);
  });

  it("an answer for an older audience is dropped", async () => {
    let finish: (e: Estimate) => void = () => {};
    actions.estimateBroadcastAction.mockImplementationOnce(() => new Promise<Estimate>((resolve) => (finish = resolve)));
    show();
    await wait();
    fireEvent.click(screen.getByRole("checkbox", { name: "Patna" }));
    await act(async () => finish({ ok: true, count: 999 }));
    expect(estimate()).not.toHaveTextContent("999");
    await wait();
    expect(estimate()).toHaveTextContent("Reaches about 12");
  });

  it("scoped staff must pick a city (one city is picked for them)", async () => {
    const view = show({ scoped: true, skills: [] });
    expect(screen.getByText(t.citiesScoped)).toBeInTheDocument();
    expect(screen.queryByText(t.skills)).toBeNull();
    expect(estimate()).toHaveTextContent(t.estimateNone);
    fillTexts();
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(t.citiesScoped);
    view.unmount();
    show({ scoped: true, cities: ["Begusarai"] });
    expect(screen.getByRole("checkbox", { name: "Begusarai" })).toBeChecked();
  });

  it("sends now with both languages and a link; previews as typed", async () => {
    show();
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(t.fillAll);
    fillTexts();
    expect(screen.getAllByText("18/60")).toHaveLength(2);
    expect(screen.getByText("Training on Sunday")).toBeInTheDocument(); // the preview
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: "https://evil.example" } });
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(t.badLink);
    fireEvent.change(screen.getByLabelText(t.link), { target: { value: " /app/book/ac-repair " } });
    await click(t.send);
    expect(actions.createBroadcastAction).toHaveBeenCalledWith({ to: "partners", cities: [], skills: [], ...texts, link: "/app/book/ac-repair" });
    expect(router.push).toHaveBeenCalledWith(BASE);
  });

  it("schedules at an India time; a bad time is caught", async () => {
    show();
    fillTexts();
    fireEvent.click(screen.getByRole("radio", { name: t.later }));
    await click(t.schedule);
    expect(screen.getByRole("alert")).toHaveTextContent(t.atNeeded);
    fireEvent.change(screen.getByLabelText(t.at), { target: { value: "2026-12-12T18:30" } });
    actions.createBroadcastAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await click(t.schedule);
    expect(actions.createBroadcastAction).toHaveBeenLastCalledWith(expect.objectContaining({ sendAt: "2026-12-12T18:30:00+05:30", link: "" }));
    expect(screen.getByRole("alert")).toHaveTextContent(t.atNeeded);
    actions.createBroadcastAction.mockResolvedValueOnce({ ok: false, code: "BROADCAST_LIMIT" });
    await click(t.schedule);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.BROADCAST_LIMIT);
    fireEvent.click(screen.getByRole("radio", { name: t.now }));
    expect(screen.queryByLabelText(t.at)).toBeNull();
  });

  it("refusals and failures show their text; the button says it's saving", async () => {
    show();
    fillTexts();
    actions.createBroadcastAction.mockResolvedValueOnce({ ok: false, code: "CITY_REQUIRED" });
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.CITY_REQUIRED);
    actions.createBroadcastAction.mockRejectedValueOnce(new Error("down"));
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.generic);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.createBroadcastAction.mockRejectedValueOnce(new Error("down"));
    await click(t.send);
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.network);
    let finish: (r: Result) => void = () => {};
    actions.createBroadcastAction.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    await click(t.send);
    expect(screen.getByRole("button", { name: t.sendingNow })).toBeDisabled();
    await act(async () => finish({ ok: true }));
  });
});
