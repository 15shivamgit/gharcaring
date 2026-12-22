import { describe, expect, it } from "vitest";
import { mayNotify, noticesFor, type EventFacts } from "./rules";

// P6-T03: who is told about each booking event (06 §13).

const facts = (over: Partial<EventFacts> = {}): EventFacts => ({ actor: "system", hasMechanic: true, locked: false, ...over });
const said = (event: string, over?: Partial<EventFacts>) => noticesFor(event, facts(over)).map((n) => `${n.to}:${n.type}`);

describe("noticesFor", () => {
  it.each([
    ["created", { actor: "customer" }, ["customer:booking_created"]],
    ["created", { actor: "admin" }, ["customer:booking_created"]],
    ["offer_sent", {}, ["offered_mechanic:offer_sent"]],
    ["assigned", { actor: "mechanic" }, ["customer:booking_assigned"]],
    ["assigned", { actor: "admin" }, ["customer:booking_assigned", "mechanic:job_assigned"]],
    ["reassigned", { actor: "admin" }, ["customer:booking_assigned", "mechanic:job_assigned", "previous_mechanic:job_removed"]],
    ["unassigned", { actor: "admin", hasMechanic: false }, ["previous_mechanic:job_removed"]],
    ["rescheduled", { actor: "customer" }, ["mechanic:job_rescheduled"]],
    ["rescheduled", { actor: "customer", hasMechanic: false }, []],
    ["journey_started", { actor: "mechanic" }, ["customer:journey_started"]],
    ["arrived", { actor: "mechanic" }, ["customer:technician_arrived"]],
    ["estimate_submitted", { actor: "mechanic" }, ["customer:estimate_ready"]],
    ["estimate_approved", { actor: "customer" }, ["mechanic:estimate_approved"]],
    ["estimate_rejected", { actor: "customer" }, ["mechanic:estimate_rejected"]],
    // P8-T18 (06 §16): the scrap offer, the customer's answer, the payment to the customer.
    ["scrap_offer_sent", { actor: "mechanic" }, ["customer:scrap_offer"]],
    ["scrap_offer_accepted", { actor: "customer" }, ["mechanic:scrap_accepted"]],
    ["scrap_offer_declined", { actor: "customer" }, ["mechanic:scrap_declined"]],
    ["scrap_paid", { actor: "mechanic" }, ["customer:scrap_paid"]],
    ["completed", { actor: "mechanic" }, ["customer:job_completed"]],
    // P7-T02: "Customer pays online" asks them to pay; their online payment tells the technician.
    ["completed", { actor: "mechanic", payOnline: true }, ["customer:payment_due"]],
    ["payment_recorded", { actor: "customer" }, ["mechanic:payment_received"]],
    ["payment_recorded", { actor: "customer", hasMechanic: false }, []],
    // P7-T03: Razorpay's webhook settled it.
    ["payment_recorded", { actor: "system" }, ["mechanic:payment_received"]],
    ["payment_recorded", { actor: "admin" }, []],
    // P7-T08: a refund went back — the customer hears, whoever started it.
    ["refunded", { actor: "admin" }, ["customer:refund_processed"]],
    ["refunded", { actor: "system" }, ["customer:refund_processed"]],
    ["cancelled", { actor: "customer" }, ["mechanic:job_cancelled"]],
    ["cancelled", { actor: "customer", hasMechanic: false }, []],
    ["cancelled", { actor: "admin" }, ["customer:booking_cancelled", "mechanic:job_cancelled"]],
    ["cancelled", { actor: "admin", hasMechanic: false }, ["customer:booking_cancelled"]],
    ["slot_reminder", {}, ["customer:visit_reminder", "mechanic:job_reminder"]],
    ["slot_reminder", { hasMechanic: false }, []],
    ["not_started_alert", {}, ["admins:job_not_started"]],
    ["unassigned_alert", {}, ["admins:booking_needs_staff"]],
    ["otp_failed", { actor: "mechanic", locked: true }, ["admins:otp_locked"]],
    ["otp_failed", { actor: "mechanic" }, []],
    // Warranty re-visits (P8-T13): the request is confirmed to the customer and goes to staff.
    ["revisit_requested", { actor: "customer", hasMechanic: false }, ["customer:revisit_requested", "admins:revisit_waiting"]],
    ["revisit_approved", { actor: "admin", hasMechanic: false }, ["customer:revisit_approved"]],
    ["revisit_rejected", { actor: "admin", hasMechanic: false }, ["customer:revisit_rejected"]],
  ] as const)("%s %j → %j", (event, over, expected) => {
    expect(said(event, over)).toEqual(expected);
  });

  it.each(["offer_rejected", "offer_expired", "dispatch_exhausted", "note", "photos_added", "otp_verified", "estimate_revised", "payment_recorded", "flagged"])(
    "%s: nobody",
    (event) => {
      expect(said(event, { actor: "mechanic", locked: true })).toEqual([]);
      expect(mayNotify(event, "mechanic")).toBe(false);
    },
  );

  it("mayNotify: a cheap yes before the booking is read", () => {
    expect(mayNotify("otp_failed", "mechanic")).toBe(true);
    expect(mayNotify("rescheduled", "customer")).toBe(true);
    expect(mayNotify("payment_recorded", "customer")).toBe(true);
  });
});
