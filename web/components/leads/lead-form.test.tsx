import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { LeadForm } from "./lead-form";

// AC-T23 (09 §6.7b): the public contact / call-back / partner-enquiry form.

type Result = { ok: true } | { ok: false; code: string; field?: string };
const actions = vi.hoisted(() => ({ submitLeadAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true })) }));
vi.mock("@/lib/actions/leads", () => actions);

const t = en.leads;
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  actions.submitLeadAction.mockReset().mockResolvedValue({ ok: true });
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  window.history.replaceState(null, "", "/en/services/ac-repair?utm_source=fb&utm_campaign=diwali");
});

describe("LeadForm", () => {
  it("a call-back: sends the service, city, consent and UTM; then thanks with the number", async () => {
    render(<LeadForm form="callback" source="service_page" service="ac-repair" locale="en" t={t} />);
    // No email or topic on a call-back; the phone field has no name (never in a URL).
    expect(screen.queryByLabelText(t.email)).toBeNull();
    expect(screen.queryByLabelText(t.topic)).toBeNull();
    expect(screen.getByLabelText(t.phone)).not.toHaveAttribute("name");
    type(t.name, "Ravi Kumar");
    type(t.phone, "98765 43210x");
    type(t.city, "patna");
    type(t.messageCallback, "AC not cooling");
    fireEvent.click(screen.getByLabelText(t.marketing));
    await send(t.submitCallback);
    expect(actions.submitLeadAction).toHaveBeenCalledWith({
      form: "callback",
      source: "service_page",
      topic: "general",
      name: "Ravi Kumar",
      phone: "98765 43210",
      email: undefined,
      city: "patna",
      message: "AC not cooling",
      service: "ac-repair",
      marketing: true,
      website: "",
      utm: { utm_source: "fb", utm_medium: null, utm_campaign: "diwali" },
    });
    expect(screen.getByTestId("lead-sent")).toHaveTextContent("Our team will call you on 98765 43210 during working hours.");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.another })));
    expect(screen.getByLabelText(t.messageCallback)).toHaveValue("");
    expect(screen.getByLabelText(t.name)).toHaveValue("Ravi Kumar");
  });

  it("contact: topic, email and the longer message; a bad field is marked", async () => {
    actions.submitLeadAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", field: "email" });
    render(<LeadForm form="contact" source="contact_page" locale="hi" t={t} />);
    expect(screen.getByRole("option", { name: "बेगूसराय" })).toBeInTheDocument();
    type(t.topic, "bulk");
    type(t.email, "nope");
    type(t.messageContact, "We need AMC for 12 ACs");
    await send(t.submitContact);
    expect(actions.submitLeadAction).toHaveBeenLastCalledWith(expect.objectContaining({ form: "contact", topic: "bulk", email: "nope", city: "begusarai", marketing: false }));
    expect(screen.getByRole("alert")).toHaveTextContent(t.errEmail);
    expect(screen.getByLabelText(t.email)).toHaveAttribute("aria-invalid", "true");

    type(t.topic, "general");
    actions.submitLeadAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", field: "message" });
    await send(t.submitContact);
    expect(actions.submitLeadAction).toHaveBeenLastCalledWith(expect.objectContaining({ topic: "general" }));
    expect(screen.getByRole("alert")).toHaveTextContent(t.errMessageContact);

    actions.submitLeadAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", field: "source" });
    await send(t.submitContact);
    expect(screen.getByRole("alert")).toHaveTextContent(t.errUnavailable);
  });

  it("partner: its own labels; rate limit, unavailable and offline errors", async () => {
    render(<LeadForm form="partner" source="partner_page" locale="en" t={t} />);
    expect(screen.getByLabelText(t.messagePartner)).toBeInTheDocument();
    actions.submitLeadAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", field: "message" });
    await send(t.submitPartner);
    expect(screen.getByRole("alert")).toHaveTextContent(t.errMessageShort);

    actions.submitLeadAction.mockResolvedValueOnce({ ok: false, code: "RATE_LIMITED" });
    await send(t.submitPartner);
    expect(screen.getByRole("alert")).toHaveTextContent(t.errRateLimited);

    actions.submitLeadAction.mockRejectedValueOnce(new Error("down"));
    await send(t.submitPartner);
    expect(screen.getByRole("alert")).toHaveTextContent(t.errUnavailable);

    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    actions.submitLeadAction.mockRejectedValueOnce(new Error("offline"));
    await send(t.submitPartner);
    expect(screen.getByRole("alert")).toHaveTextContent(t.errNetwork);
  });

  it("Notify me (P4-T05): no message box, sends the PIN, thanks for the area", async () => {
    render(<LeadForm form="area" source="area_check" pincode="848201" locale="en" t={t} />);
    expect(screen.queryByLabelText(t.messageCallback)).toBeNull();
    expect(screen.queryByLabelText(t.messagePartner)).toBeNull();
    type(t.name, "Asha");
    type(t.phone, "9876543210");
    await send(t.submitArea);
    expect(actions.submitLeadAction).toHaveBeenCalledWith(expect.objectContaining({ form: "area", source: "area_check", pincode: "848201", message: "" }));
    expect(screen.getByTestId("lead-sent")).toHaveTextContent(t.thanksArea);
  });

  it("sends the honeypot as it is (the server ignores the lead), and only once while sending", async () => {
    let resolve: (r: Result) => void = () => {};
    actions.submitLeadAction.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const { container } = render(<LeadForm form="callback" source="booking_help" locale="en" t={t} />);
    const trap = container.querySelector<HTMLInputElement>('input[name="website"]')!;
    expect(trap).toHaveAttribute("tabindex", "-1");
    fireEvent.change(trap, { target: { value: "http://spam" } });
    const form = screen.getByTestId("lead-form-callback");
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(actions.submitLeadAction).toHaveBeenCalledTimes(1);
    expect(actions.submitLeadAction).toHaveBeenCalledWith(expect.objectContaining({ website: "http://spam", source: "booking_help", service: undefined }));
    expect(screen.getByRole("button", { name: t.sending })).toBeDisabled();
    await act(async () => resolve({ ok: true }));
    expect(screen.getByTestId("lead-sent")).toBeInTheDocument();
  });
});
