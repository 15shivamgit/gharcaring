// Enum value lists (03-data-model §1). Append new values at the end only — never reorder or rename.

export const userRoles = ["customer", "mechanic", "admin"] as const;
export type UserRole = (typeof userRoles)[number];

export const appLocales = ["en", "hi"] as const;
export type AppLocale = (typeof appLocales)[number];

/** `files.kind` — decides who may read a file (03-data-model §6). */
export const fileKinds = ["avatar", "mechanic_doc", "booking_photo", "cms_media", "complaint_photo", "chat_photo"] as const;
export type FileKind = (typeof fileKinds)[number];

// Mechanics (P2-T02)
export const mechanicStatuses = ["draft", "pending_review", "approved", "rejected", "suspended"] as const;
export type MechanicStatus = (typeof mechanicStatuses)[number];

export const employmentTypes = ["in_house", "partner"] as const;
export type EmploymentType = (typeof employmentTypes)[number];

/** Notification templates and broadcasts (AC-T08, 09 §6.6): push = push + in-app in v1. */
export const messageChannels = ["push", "in_app", "sms"] as const;
export type MessageChannel = (typeof messageChannels)[number];
export const broadcastStatuses = ["scheduled", "sent", "cancelled"] as const;
export type BroadcastStatus = (typeof broadcastStatuses)[number];

/** Partner quality actions (AC-T06, 09 §6.3 / §8 `mechanic_actions`). */
export const mechanicActionTypes = ["warning", "pause", "unpause", "suspend", "reinstate"] as const;
export type MechanicActionType = (typeof mechanicActionTypes)[number];

// Mechanic documents (P3-T01, ADR-017)
export const documentTypes = ["id_front", "id_back", "selfie", "certificate"] as const;
export type DocumentType = (typeof documentTypes)[number];

export const documentStatuses = ["pending", "accepted", "rejected"] as const;
export type DocumentStatus = (typeof documentStatuses)[number];

/** Which government ID the id_front/id_back photos show. Never a full Aadhaar number. */
export const idKinds = ["masked_aadhaar", "voter_id", "driving_licence", "pan"] as const;
export type IdKind = (typeof idKinds)[number];

/** `service_categories.kind`, copied to `bookings.service_kind` (P8-T18, 06 §16): a scrap pickup pays the customer. */
export const serviceKinds = ["repair", "scrap"] as const;
export type ServiceKind = (typeof serviceKinds)[number];

/** `scrap_offers.status` (P8-T18): `declined` with no `responded_at` = superseded by a revision. */
export const scrapOfferStatuses = ["pending", "accepted", "declined"] as const;
export type ScrapOfferStatus = (typeof scrapOfferStatuses)[number];

// P9-T01 (06 §17): ₹ off or % off.
export const couponKinds = ["flat", "percent"] as const;
export type CouponKind = (typeof couponKinds)[number];

/** customer_plans.status / method (P9-T08, 06 §18.2): `pending` = the Razorpay order is open. */
export const customerPlanStatuses = ["pending", "active", "expired", "cancelled"] as const;
export type CustomerPlanStatus = (typeof customerPlanStatuses)[number];
export const customerPlanMethods = ["razorpay", "upi", "cash"] as const;
export type CustomerPlanMethod = (typeof customerPlanMethods)[number];

/** referrals.status (P9-T02, 06 §17.2). */
export const referralStatuses = ["pending", "rewarded", "capped"] as const;
export type ReferralStatus = (typeof referralStatuses)[number];

// In-app chat (P9-T11, 06 §19)
export const chatSenders = ["customer", "technician"] as const;
export type ChatSender = (typeof chatSenders)[number];
/** Why the other side reported a message (P9-T13, 06 §19.5). */
export const chatReportReasons = ["abusive", "pay_outside", "spam", "other"] as const;
export type ChatReportReason = (typeof chatReportReasons)[number];

// Bookings (P2-T02, 06-module-booking.md)
export const bookingStatuses = [
  "pending",
  "assigned",
  "on_the_way",
  "arrived",
  "inspecting",
  "estimate_sent",
  "in_repair",
  "completed",
  "cancelled",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const timeSlots = ["09_12", "12_15", "15_18", "18_20"] as const;
export type TimeSlot = (typeof timeSlots)[number];

export const paymentStatuses = ["unpaid", "paid", "refunded", "partially_refunded"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

export const actorTypes = ["customer", "mechanic", "admin", "system"] as const;
export type ActorType = (typeof actorTypes)[number];

export const bookingSources = ["app", "phone", "whatsapp", "walk_in"] as const;
export type BookingSource = (typeof bookingSources)[number];

export const photoKinds = ["problem", "before", "after"] as const;
export type PhotoKind = (typeof photoKinds)[number];

// Estimates and payments (P3-T07, 06-module-booking §6)
export const estimateStatuses = ["pending", "approved", "rejected"] as const;
export type EstimateStatus = (typeof estimateStatuses)[number];

/** A dispatch offer to one mechanic (03-data-model `booking_offers`, P4-T07). */
export const offerStatuses = ["offered", "accepted", "rejected", "expired", "withdrawn"] as const;
export type OfferStatus = (typeof offerStatuses)[number];

export const paymentMethods = ["cash", "upi_direct", "razorpay"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];

/** `payments.status` (a single money movement), not `bookings.payment_status`. */
export const paymentTxnStatuses = ["created", "captured", "failed", "refunded"] as const;
export type PaymentTxnStatus = (typeof paymentTxnStatuses)[number];

/** `payments.paid_to`: whose account got the money (P3-T10; the Phase 7 ledger reads it). */
export const paymentPayees = ["mechanic", "company"] as const;
export type PaymentPayee = (typeof paymentPayees)[number];

/** `webhook_events` (P7-T03, 05 §6.3): who sent it, and whether it changed anything. */
export const webhookProviders = ["razorpay"] as const;
export type WebhookProvider = (typeof webhookProviders)[number];
export const webhookOutcomes = ["applied", "ignored"] as const;
export type WebhookOutcome = (typeof webhookOutcomes)[number];

/** `refunds.status` (P7-T08, 05 §6.4): requested → pending → processed, or failed. */
export const refundStatuses = ["requested", "pending", "processed", "failed"] as const;
export type RefundStatus = (typeof refundStatuses)[number];

/** `mechanic_ledger.entry_type` (P7-T04, 03 §mechanic_ledger): signed; balance > 0 = GharCare owes the partner. */
// `plan_visit` (P9-T09, 06 §18.3): GharCare pays the partner the plan's technician pay for a plan visit.
export const ledgerEntryTypes = ["job_earning", "commission", "collected", "payout", "adjustment", "scrap_margin", "discount_credit", "plan_visit"] as const;
export type LedgerEntryType = (typeof ledgerEntryTypes)[number];

// Store opening hours (P3-T15): the days a store is shut.
export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];

// Notifications (P6-T01, 03-data-model §3)
/** `push_subscriptions.app`: which installed app (scope) subscribed. */
export const pushApps = ["customer", "partner"] as const;
export type PushApp = (typeof pushApps)[number];

/** `notifications.push_status`: the push copy's outbox state (P6-T03 sends and retries). */
export const pushStatuses = ["pending", "sent", "failed", "skipped"] as const;
export type PushStatus = (typeof pushStatuses)[number];

/** `sms_messages.status` (P6-T10): the status SMS outbox, like `push_status`. */
export const smsStatuses = ["pending", "sent", "failed", "skipped"] as const;
export type SmsStatus = (typeof smsStatuses)[number];

/** `sms_messages.channel` (P9-T05, 05 §3.3): the status SMS, or the WhatsApp booking update. */
export const smsChannels = ["sms", "whatsapp"] as const;
export type SmsChannel = (typeof smsChannels)[number];

/** `staff_members.staff_role` (AC-T01, ADR-021): what a staff member may do (09 §2 matrix). */
export const staffRoles = ["super_admin", "ops_manager", "ops_agent", "field_agent", "finance", "content_editor"] as const;
export type StaffRole = (typeof staffRoles)[number];

// Leads & subscribers (AC-T23, 09 §6.7b)
/** `leads.type`: which form (or flow) the enquiry came from. */
export const leadTypes = ["contact", "callback", "partner_enquiry", "area_interest", "bulk_amc"] as const;
export type LeadType = (typeof leadTypes)[number];

/** `leads.status`: new → contacted → follow_up → converted (final) / closed (reopen → contacted). */
export const leadStatuses = ["new", "contacted", "follow_up", "converted", "closed"] as const;
export type LeadStatus = (typeof leadStatuses)[number];

/** `leads.source`: the page the form was on. */
export const leadSources = ["contact_page", "service_page", "booking_help", "partner_page", "area_check"] as const;
export type LeadSource = (typeof leadSources)[number];

/** `marketing_subscribers.channels` values. */
export const subscriberChannels = ["whatsapp", "sms", "email"] as const;
export type SubscriberChannel = (typeof subscriberChannels)[number];

/** CMS content state (AC-T09, 09 §8): `draft` = unpublished changes, `published` = live is the draft. */
export const cmsStatuses = ["draft", "published", "archived"] as const;
export type CmsStatus = (typeof cmsStatuses)[number];
export const cmsPageTypes = ["legal", "info"] as const;
export type CmsPageType = (typeof cmsPageTypes)[number];
/** Banners (AC-T13, 09 §7.3): where a banner shows, its look, and who it is for (follows the placement). */
export const bannerPlaces = ["site_top", "app_home", "partner_home", "booking_flow"] as const;
export type BannerPlace = (typeof bannerPlaces)[number];
export const bannerStyles = ["info", "offer", "warning"] as const;
export type BannerStyle = (typeof bannerStyles)[number];
export const bannerAudiences = ["all", "customers", "partners"] as const;
export type BannerAudience = (typeof bannerAudiences)[number];
/** Popups (AC-T22): website visitors (marketing pages) or customers (customer app home). */
export const popupAudiences = ["visitors", "customers"] as const;
export type PopupAudience = (typeof popupAudiences)[number];
export const popupTriggers = ["delay", "scroll"] as const;
export type PopupTrigger = (typeof popupTriggers)[number];

/** Complaints (P8-T03, 06 §15): status, what went wrong, and the timeline's event kinds. */
export const complaintStatuses = ["open", "in_progress", "resolved"] as const;
export type ComplaintStatus = (typeof complaintStatuses)[number];
export const complaintCategories = ["quality", "behaviour", "overcharge", "damage", "other"] as const;
export type ComplaintCategory = (typeof complaintCategories)[number];
export const complaintEventKinds = ["raised", "started", "note", "resolved", "reopened"] as const;
export type ComplaintEventKind = (typeof complaintEventKinds)[number];

/** Privacy requests (AC-T16, 09 §6.8): what the person asks for, how it came in, and where it stands. */
export const privacyRequestTypes = ["export", "delete", "correct"] as const;
export type PrivacyRequestType = (typeof privacyRequestTypes)[number];
export const privacyRequestChannels = ["phone", "whatsapp", "email", "in_person", "letter"] as const;
export type PrivacyRequestChannel = (typeof privacyRequestChannels)[number];
export const privacyRequestStatuses = ["open", "done", "rejected"] as const;
export type PrivacyRequestStatus = (typeof privacyRequestStatuses)[number];
/** `cron_runs.last_status` (AC-T16). */
export const cronRunStatuses = ["running", "ok", "error"] as const;
export type CronRunStatus = (typeof cronRunStatuses)[number];

/** Where a redirect came from (AC-T21, 09 §7.11): a service's slug change, the admin form, a CSV. */
export const redirectSources = ["auto", "manual", "import"] as const;
export type RedirectSource = (typeof redirectSources)[number];
