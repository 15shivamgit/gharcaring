/**
 * Error codes thrown by lib/data and lib/services (guides/02 §3).
 * The UI maps a code to a translated message; details go to logs, never to users.
 */
export const errorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "ROLE_ALREADY_SET",
  "ROLE_NOT_ALLOWED",
  "SMS_NOT_CONFIGURED",
  "SMS_SEND_FAILED",
  "SMS_RECENTLY_SENT",
  "FILE_TOO_LARGE",
  "FILE_TYPE_NOT_ALLOWED",
  "LIMIT_REACHED",
  "RATE_LIMITED",
  // Booking services (06-module-booking §10)
  "AREA_NOT_SERVICEABLE",
  // P4-T04: the customer's address has no map pin
  "LOCATION_REQUIRED",
  "SLOT_UNAVAILABLE",
  "DAILY_LIMIT_REACHED",
  "INVALID_TRANSITION",
  "NOT_ALLOWED",
  "DUPLICATE_REQUEST",
  // Staff assignment (P2-T10)
  "MECHANIC_NOT_APPROVED",
  "MECHANIC_BUSY",
  "MECHANIC_NO_SKILL",
  // Weekly working slots (P9-T03)
  "MECHANIC_OFF_SCHEDULE",
  "SCHEDULE_EMPTY",
  // Slot capacity (P9-T04)
  "SLOT_FULL",
  // AMC plans (P9-T07)
  "PLAN_MARGIN",
  "PLAN_ACTIVE",
  // Plan visits (P9-T09, 06 §18.3)
  "PLAN_NOT_USABLE",
  "PLAN_NO_VISITS",
  "PLAN_AFTER_END",
  "PLAN_WITH_COUPON",
  // In-app chat (P9-T11, 06 §19)
  "CHAT_CLOSED",
  // Staff assign / offer: one of the two blocked the other in the chat (P9-T14, 06 §19.6)
  "PAIR_BLOCKED",
  // Catalog (P2-T11)
  "SLUG_TAKEN",
  // Assisted booking (P2-T14)
  "NAME_REQUIRED",
  "CONSENT_REQUIRED",
  "NOT_A_CUSTOMER",
  "ASSISTED_LIMIT_REACHED",
  "CUSTOMER_BLOCKED",
  // Mechanic onboarding (P3-T01) and assisted onboarding (P3-T14)
  "APPLICATION_INCOMPLETE",
  "NOT_A_MECHANIC",
  // In-house technicians (P3-T15)
  "ALREADY_TECHNICIAN",
  // Job services (P3-T07, 06-module-booking §2)
  "OTP_INVALID",
  "OTP_LOCKED",
  "ESTIMATE_INVALID",
  "PAYMENT_MISMATCH",
  // Scrap pickup (P8-T18, 06 §16)
  "SCRAP_INVALID",
  // Coupons & referrals (P9-E5, 06 §17)
  "COUPON_INVALID",
  "COUPON_EXPIRED",
  "COUPON_SERVICE",
  "COUPON_FIRST_BOOKING",
  "COUPON_USED",
  "COUPON_LIMIT",
  "REFERRAL_SELF",
  "COUPON_CODE_TAKEN",
  "COUPON_CODE_LOCKED",
  // Pay online (P7-T02, 05 §6.2)
  "PAYMENTS_OFF",
  "PAYMENT_PROVIDER_ERROR",
  "PAYMENT_INVALID",
  "ALREADY_PAID",
  // Refunds (P7-T08, 05 §6.4)
  "REFUND_TOO_MUCH",
  "REFUND_UNSURE",
  // Payouts (P7-T06, 09 §6.5)
  "PAYOUT_TOO_MUCH",
  "PAYOUT_REFERENCE_USED",
  // Dispatch (P4-T07)
  "OFFER_NO_LONGER_AVAILABLE",
  // Staff offer from the dispatch queue (AC-T04)
  "MECHANIC_UNAVAILABLE",
  // Partner quality (AC-T06)
  "MECHANIC_PAUSED",
  // Notification templates & broadcasts (AC-T08)
  "TEMPLATE_UNKNOWN_VARIABLE",
  "BROADCAST_LIMIT",
  "CITY_REQUIRED",
  // CMS & media library (AC-T09)
  "CONTENT_CHANGED",
  "MEDIA_IN_USE",
  // Home page editor & site settings (AC-T10)
  "CONTENT_INCOMPLETE",
  // Feature flags (AC-T07)
  "BOOKINGS_PAUSED",
  "NEW_CUSTOMERS_PAUSED",
  "PARTNER_SIGNUPS_PAUSED",
  // Admin settings (P4-T10)
  "SETTINGS_CHANGED",
  // Reviews (P6-T06, 06 §14)
  "ALREADY_REVIEWED",
  "REVIEW_WINDOW_CLOSED",
  // Complaints (P8-T03, 06 §15)
  "COMPLAINT_EXISTS",
  "COMPLAINT_WINDOW_CLOSED",
  // Account deletion (P8-T02, guides/05 §5.1)
  "ACTIVE_BOOKING",
  "BALANCE_OPEN",
  "ACCOUNT_DELETED",
  // Privacy requests (AC-T16, 09 §6.8)
  "REQUEST_CLOSED",
  // Staff & roles (AC-T17, 09 §6.8)
  "ALREADY_STAFF",
  "STAFF_NUMBER_IN_USE",
  "LAST_SUPER_ADMIN",
  "CANT_CHANGE_SELF",
  // Redirect manager (AC-T21, 09 §7.11)
  "REDIRECT_PATH",
  "REDIRECT_LOOP",
  "REDIRECT_EXISTS",
  "REDIRECT_TOO_MANY",
  // Warranty re-visits (P8-T13, 06 §12)
  "REVISIT_NOT_ALLOWED",
  "REVISIT_WINDOW_CLOSED",
  "REVISIT_EXISTS",
  "REVISIT_NOT_APPROVED",
  "REVISIT_LABOUR_FREE",
] as const;

export type ErrorCode = (typeof errorCodes)[number];

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message?: string) {
    super(message ?? code);
    this.name = "AppError";
    this.code = code;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Result shape returned by Server Actions (guides/02 §3). */
export type ActionResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };
