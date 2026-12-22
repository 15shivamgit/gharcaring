import type { ActorType } from "@/lib/db/schema/enums";
import type { NotificationType } from "./catalog";

/*
 * Who is told about a booking event (06 §13, P6-T03). Pure: `notifyBookingEvent`
 * (lib/services/notify.ts) turns the answer into rows inside the event's transaction. Nobody is
 * told about what they did themselves; "Booking confirmed" is the one exception.
 */

export type Recipient = "customer" | "mechanic" | "offered_mechanic" | "previous_mechanic" | "admins";
export type Notice = { to: Recipient; type: NotificationType };

export type EventFacts = {
  /** Who wrote the event. */
  actor: ActorType;
  /** A technician is on the booking (after the event's own change). */
  hasMechanic: boolean;
  /** The wrong start code just reached the limit (`otp_failed`). */
  locked: boolean;
  /** Completed with "Customer pays online" (`completed` payload `method: "razorpay"`, P7-T02). */
  payOnline?: boolean;
};

const customer = (type: NotificationType): Notice => ({ to: "customer", type });
const mechanic = (type: NotificationType): Notice => ({ to: "mechanic", type });

export function noticesFor(event: string, facts: EventFacts): Notice[] {
  switch (event) {
    case "created":
      return [customer("booking_created")];
    case "offer_sent":
      return [{ to: "offered_mechanic", type: "offer_sent" }];
    case "assigned":
      // By accepting an offer, the technician knows already.
      return facts.actor === "mechanic" ? [customer("booking_assigned")] : [customer("booking_assigned"), mechanic("job_assigned")];
    case "reassigned":
      return [customer("booking_assigned"), mechanic("job_assigned"), { to: "previous_mechanic", type: "job_removed" }];
    case "unassigned":
      return [{ to: "previous_mechanic", type: "job_removed" }];
    case "rescheduled":
      return facts.hasMechanic ? [mechanic("job_rescheduled")] : [];
    case "journey_started":
      return [customer("journey_started")];
    case "arrived":
      return [customer("technician_arrived")];
    case "estimate_submitted":
      return [customer("estimate_ready")];
    case "estimate_approved":
      return [mechanic("estimate_approved")];
    case "estimate_rejected":
      return [mechanic("estimate_rejected")];
    // Scrap pickup (P8-T18, 06 §16).
    case "scrap_offer_sent":
      return [customer("scrap_offer")];
    case "scrap_offer_accepted":
      return [mechanic("scrap_accepted")];
    case "scrap_offer_declined":
      return [mechanic("scrap_declined")];
    case "scrap_paid":
      return [customer("scrap_paid")];
    case "completed":
      return [customer(facts.payOnline ? "payment_due" : "job_completed")];
    case "payment_recorded":
      // Paid online: the customer's Checkout (P7-T02) or Razorpay's webhook (P7-T03). A technician recording cash knows already.
      return facts.actor !== "mechanic" && facts.actor !== "admin" && facts.hasMechanic ? [mechanic("payment_received")] : [];
    case "refunded":
      // A refund went back to the customer (P7-T08: staff in the app, or Razorpay's dashboard).
      return [customer("refund_processed")];
    case "cancelled":
      return [...(facts.actor === "customer" ? [] : [customer("booking_cancelled")]), ...(facts.hasMechanic ? [mechanic("job_cancelled")] : [])];
    case "slot_reminder":
      return facts.hasMechanic ? [customer("visit_reminder"), mechanic("job_reminder")] : [];
    case "not_started_alert":
      return [{ to: "admins", type: "job_not_started" }];
    case "unassigned_alert":
      return [{ to: "admins", type: "booking_needs_staff" }];
    // Warranty re-visits (P8-T13, 06 §12): the customer's own request is confirmed, like "created".
    case "revisit_requested":
      return [customer("revisit_requested"), { to: "admins", type: "revisit_waiting" }];
    case "revisit_approved":
      return [customer("revisit_approved")];
    case "revisit_rejected":
      return [customer("revisit_rejected")];
    case "otp_failed":
      return facts.locked ? [{ to: "admins", type: "otp_locked" }] : [];
    default:
      return [];
  }
}

/** Events that can notify anyone (a cheap check before the booking is read). */
export function mayNotify(event: string, actor: ActorType): boolean {
  return noticesFor(event, { actor, hasMechanic: true, locked: true }).length > 0;
}
