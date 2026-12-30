import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname),
      // `server-only` throws outside a React Server environment; unit tests import server code too.
      "server-only": path.resolve(import.meta.dirname, "tests/db/server-only-stub.ts"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "tests/e2e/**", "tests/db/**"],
    // `pnpm test:coverage`: code that must stay fully tested (07 §3–§5, §9: the live-location sender
    // P5-T02, the partner app's journey card P5-T03, the ETA maths P5-T05, the customer's live card
    // P5-T06, the GPS simulator P5-T08), the push subscription check (the SSRF guard, P6-T01) and
    // Web Push itself (encryption, VAPID, sending, the service worker's handlers, the subscribe
    // flow and its cards, P6-T02), the notification types and rules (P6-T03), and the notification
    // centre's grouping, unread badge polling, rows and "Mark all read" (P6-T04), the booking
    // reminders' timing (P6-T05), the review rules, input and rating maths (P6-T06), the rating
    // screens' components (P6-T07), the offline copy of bookings, the service worker's private-cache
    // rules, the offline page's parts and the offline banner (P6-T08), and the top navigation loader
    // (P6-T12), staff roles: permissions, adminAction, the admin menus and <Can> (AC-T01), and the
    // partner earnings maths (P7-T05), the payout run's rules (P7-T06), invoices (P7-T07) and the
    // refund / waive forms (P7-T08), and the CMS pages and re-consent (AC-T11).
    coverage: {
      provider: "v8",
      include: [
        "lib/tracking/sender.ts",
        "lib/tracking/eta.ts",
        "lib/tracking/post.ts",
        "lib/tracking/replay.ts",
        "lib/tracking/receiver.ts",
        // In-app route (P5-T04): distance left and the next turn; the Route card.
        "lib/tracking/route.ts",
        "components/partner/route-card.tsx",
        // Customer live map (P5-T06): the bike's glide and the map box.
        "lib/tracking/glide.ts",
        "components/booking/tracking-map.tsx",
        // Admin live map (P5-T07): the rules, the 30 s visible-only poll, the board.
        "lib/admin/live-map.ts",
        "lib/utils/visible-poller.ts",
        "components/admin/live-map-board.tsx",
        // System pages (AC-T16): cron run records, privacy requests (lib/admin/*.ts and lib/export/*.ts are above).
        "lib/cron/run.ts",
        "lib/cron/jobs.ts",
        "lib/validation/privacy.ts",
        "components/admin/privacy-request-actions.tsx",
        "components/admin/privacy-request-form.tsx",
        "components/admin/privacy-sla-chip.tsx",
        // Staff & roles (AC-T17; lib/admin/staff.ts is under lib/admin/*.ts).
        "lib/validation/staff.ts",
        "components/admin/staff-form.tsx",
        // Redirect manager (AC-T21): path rules, chains, CSV, the proxy's map, the actions and the screen.
        "lib/redirects/paths.ts",
        "lib/redirects/runtime.ts",
        "lib/actions/admin-redirects.ts",
        "components/admin/redirect-manager.tsx",
        // Monitoring (P8-T08): masking, Sentry events without the SDK, server / browser reports.
        "lib/monitoring/scrub.ts",
        "lib/monitoring/sentry.ts",
        "lib/monitoring/server.ts",
        "lib/monitoring/intake.ts",
        "lib/monitoring/client.ts",
        // Backups (P8-T09): file names, retention, the SQL format and the restore check.
        "lib/backup/sql.ts",
        "components/shared/error-reporter.tsx",
        "components/admin/staff-access-actions.tsx",
        "lib/hooks/use-now.ts",
        "components/booking/journey-live.tsx",
        "components/dev/gps-simulator.tsx",
        "components/partner/journey-tracker.tsx",
        "lib/hooks/use-wake-lock.ts",
        "lib/partner/journey-state.ts",
        "lib/partner/earnings.ts",
        "lib/payouts/rules.ts",
        // Refunds (P7-T08): the staff refund and waive forms.
        "components/admin/refund-actions.tsx",
        // Invoices (P7-T07): numbering, frozen details, script runs, the words on the PDF and drawing it.
        "lib/invoices/*.ts",
        "lib/validation/push.ts",
        "lib/push/*.ts",
        "lib/twa/*.ts",
        // Account deletion (P8-T02): the erasure rules.
        "lib/privacy/*.ts",
        "lib/hooks/use-push.ts",
        "components/push/push-card.tsx",
        "components/push/push-settings.tsx",
        "components/push/push-sync.tsx",
        "lib/notifications/*.ts",
        "lib/bookings/reminders.ts",
        // Warranty re-visits (P8-T13): eligibility, inputs, dispatch preference.
        "lib/bookings/warranty.ts",
        // Production cutover (P8-T10): the deploy settings check and the automated smoke test.
        "lib/ops/env-check.ts",
        "lib/ops/smoke.ts",
        // Reports (P8-T14): filters, funnel maths, the maps trigger and the pages' parts.
        "lib/reports/filters.ts",
        "lib/reports/funnel.ts",
        "lib/reports/maps.ts",
        "components/admin/reports.tsx",
        "lib/validation/warranty.ts",
        "lib/reviews/*.ts",
        "lib/validation/review.ts",
        "components/reviews/*.tsx",
        "lib/offline/*.ts",
        "components/offline/*.tsx",
        "components/shared/offline-banner.tsx",
        "lib/hooks/use-unread-count.ts",
        "components/notifications/notification-row.tsx",
        "components/notifications/mark-all-read.tsx",
        "lib/navigation/top-loader.ts",
        "components/shared/top-loader.tsx",
        // Status SMS (P6-T10): the rules, MSG91 settings and request; the resend panel.
        "lib/sms/templates.ts",
        "lib/sms/config.ts",
        "lib/sms/msg91.ts",
        "lib/sms/index.ts",
        // More ways to sign in (P8-T16): WhatsApp and e-mail senders, address rules, which methods
        // show, the browser calls, and the sign-in screen's forms.
        "lib/sms/whatsapp.ts",
        "lib/sms/whatsapp-updates.ts",
        "lib/email/*.ts",
        "lib/auth/email.ts",
        "lib/auth/methods.ts",
        "lib/auth/test-otp.ts",
        "lib/auth/client-api.ts",
        "components/auth/login-methods.tsx",
        "components/auth/phone-form.tsx",
        "components/auth/email-form.tsx",
        "components/auth/google-button.tsx",
        "lib/maps/geo.ts",
        "lib/maps/ola.ts",
        "lib/maps/index.ts",
        "lib/maps/cached.ts",
        "lib/maps/requests.ts",
        "lib/maps/http.ts",
        // Static map preview & Navigate (P4-T09): the links, the colour-mode hook and the picture.
        "lib/maps/links.ts",
        "lib/hooks/use-color-mode.ts",
        "components/map/static-map.tsx",
        // MapView & LocationPicker (P4-T03): the map wrapper, the picker, its rules and calls, Ola's style.
        "components/map/map-view.tsx",
        "components/map/location-picker.tsx",
        "lib/maps/picker.ts",
        "lib/maps/client.ts",
        "lib/maps/style.ts",
        // Service areas (P4-T05): inside / outside, the PIN import, the area input, the PIN check.
        "lib/areas/rules.ts",
        "lib/areas/pincode-import.ts",
        "lib/validation/areas.ts",
        "components/marketing/pincode-check.tsx",
        "components/marketing/home-sections.tsx",
        "components/marketing/service-directory.tsx",
        "components/admin/booking-sms.tsx",
        // Public track page (P6-T11): the ID, name and ETA-band rules; the form.
        "lib/tracking/public.ts",
        "components/track/track-form.tsx",
        // Staff roles (AC-T01): the permission checks, the action wrapper, the menus and <Can>.
        "lib/auth/permissions.ts",
        "lib/auth/admin-action.ts",
        // Staff two-step sign-in (P8-T04): the rules, the code step and the setup screen.
        "lib/auth/mfa-rules.ts",
        "components/auth/two-factor-form.tsx",
        "components/auth/mfa-setup.tsx",
        "components/admin/admin-nav.tsx",
        "components/admin/can.tsx",
        // Admin UI kit (AC-T02): the table, chips, chooser, views, export, palette, dialogs; the
        // URL filters, the localStorage hook and the CSV writer.
        "components/admin/kit/*.tsx",
        "components/admin/admin-command.tsx",
        // Customers (AC-T05): tags, notes, block / unblock, and their input rules.
        "components/admin/customer-actions.tsx",
        "lib/validation/customer.ts",
        "lib/admin/*.ts",
        "lib/export/*.ts",
        // Leads & subscribers (AC-T23): the public form, the staff lead actions, the shared action
        // runner and the input rules.
        "components/leads/lead-form.tsx",
        "components/admin/lead-actions.tsx",
        "components/admin/kit/use-runner.ts",
        "lib/validation/lead.ts",
        // Dispatch queue (AC-T04): the picks and late slots, the timers and sound, Offer / Assign.
        "lib/bookings/dispatch-queue.ts",
        "components/admin/dispatch-live.tsx",
        "components/admin/dispatch-pick.tsx",
        // Dashboard v2 (AC-T03): widgets per role, trends, sparklines, the mini map, bars; the bottom bar's More.
        "lib/admin/dashboard-widgets.ts",
        "components/admin/dashboard-charts.tsx",
        "components/admin/admin-more-button.tsx",
        // Partner quality (AC-T06): metrics, thresholds, sorting, pauses; the Performance section,
        // the Quality actions card and the partner home notice.
        "lib/partners/performance.ts",
        "components/admin/partner-performance.tsx",
        "components/admin/quality-actions.tsx",
        "components/partner/quality-notice.tsx",
        // Communication (AC-T08): template variables and preview, broadcast rules and input; the
        // editor, versions, tabs, the broadcast form and cancel.
        "lib/comms/*.ts",
        "lib/validation/comms.ts",
        "components/admin/comms-tabs.tsx",
        "components/admin/template-editor.tsx",
        "components/admin/template-versions.tsx",
        "components/admin/broadcast-form.tsx",
        "components/admin/broadcast-cancel.tsx",
        // CMS foundation & media library (AC-T09)
        "lib/cms/tags.ts",
        "lib/cache/expire-tags.ts",
        "lib/cms/localize.ts",
        "lib/cms/preview.ts",
        "lib/cms/json.ts",
        "lib/cms/markdown.ts",
        "components/cms/markdown.tsx",
        "lib/files/dimensions.ts",
        "lib/validation/cms.ts",
        "lib/actions/admin-cms.ts",
        "components/admin/media-library.tsx",
        // home page sections, site settings, the home editor and its forms (AC-T10)
        "lib/cms/home.ts",
        "lib/cms/site-settings.ts",
        "components/admin/home-editor.tsx",
        "components/admin/site-settings-form.tsx",
        "components/admin/website-tabs.tsx",
        "components/admin/promo-tabs.tsx",
        // Pages (AC-T11): fixed pages and slugs, version diffs, re-consent versions; the page editor,
        // Markdown field, New page form and the re-consent sheet.
        "lib/cms/pages.ts",
        "lib/cms/diff.ts",
        "lib/cms/tokens.ts",
        "lib/cms/token-values.ts",
        "lib/cms/faqs.ts",
        "lib/cms/testimonials.ts",
        "lib/actions/admin-cms-lists.ts",
        "components/admin/faq-manager.tsx",
        "components/admin/testimonial-manager.tsx",
        // Banners (AC-T13): the rules, the strip, the editor, the actions; cityKeyOf
        "lib/cms/banners.ts",
        "lib/actions/admin-banners.ts",
        // Finance views (AC-T15): the CSV actions (the filters are lib/payments, the CSVs lib/export).
        "lib/actions/admin-payments.ts",
        "components/shared/banner-strip.tsx",
        "components/admin/banner-manager.tsx",
        // Hero slides (AC-T18): the rules, the carousel, the editor, the actions (the list is kit/).
        "lib/cms/hero-slides.ts",
        "lib/actions/admin-hero-slides.ts",
        "components/marketing/hero-slides.tsx",
        "components/admin/hero-slide-manager.tsx",
        // Menus (AC-T19): the rules and defaults, the editor, the actions, one public link.
        "lib/cms/menus.ts",
        "lib/actions/admin-menus.ts",
        "components/admin/menu-manager.tsx",
        "components/layout/menu-link.tsx",
        // Theme & branding (AC-T20): presets + contrast, the form, the save action.
        "lib/brand/theme.ts",
        // Dark mode (P8-T15): the head script, the stored choice and the header switch.
        "lib/brand/color-mode.ts",
        "components/shared/color-mode-toggle.tsx",
        // Security review (P8-T05): inline JSON escaping, client IP + capped body reads, the
        // in-memory limiter, the Content-Security-Policy and the data export's shaping.
        "lib/utils/json-ld.ts",
        "lib/utils/request.ts",
        "lib/utils/rate-limit.ts",
        "lib/security/csp.ts",
        "lib/export/user-data.ts",
        "lib/actions/admin-theme.ts",
        "components/admin/theme-form.tsx",
        // Announcement bar, popups, tracking tags (AC-T22): rules, consent, public parts, editors, actions.
        "lib/cms/announcement.ts",
        "lib/cms/popups.ts",
        "lib/consent/consent.ts",
        "lib/actions/admin-promos.ts",
        "components/shared/announcement-rotator.tsx",
        "components/shared/popup-watcher.tsx",
        "components/shared/popup-dialog.tsx",
        "components/shared/tracking-tags.tsx",
        "components/shared/cookie-choices.tsx",
        "components/admin/announcement-editor.tsx",
        "components/admin/popup-manager.tsx",
        "lib/catalog/cities.ts",
        "lib/legal/consent.ts",
        "components/admin/page-editor.tsx",
        "components/admin/markdown-field.tsx",
        "components/admin/new-page-form.tsx",
        "components/legal/consent-sheet.tsx",
        // payments provider: Razorpay settings, signatures, orders and refunds (P7-T01)
        "lib/payments/*.ts",
        // Pay online: the customer's button and Checkout loader (P7-T02)
        "components/booking/pay-online.tsx",
        // Complaints: the rules, the report form, the customer's card and the staff actions (P8-T03)
        "lib/complaints/*.ts",
        "components/complaints/*.tsx",
        "components/admin/complaint-actions.tsx",
        // Local SEO (P8-T07 + AC-T14): city-page rules, service-page SEO, canonical / hreflang and
        // JSON-LD, the save action and the SEO editors.
        "lib/cms/city-pages.ts",
        "lib/cms/service-seo.ts",
        "lib/seo/*.ts",
        "lib/actions/admin-city-pages.ts",
        "components/admin/seo-fields.tsx",
        "components/admin/city-page-editor.tsx",
        "components/admin/service-seo-card.tsx",
        "components/marketing/faq-list.tsx",
        // Scrap pickup (P8-T18, 06 §16): the weights and money, the fee label, the offer and slip,
        // the customer's answer, the partner's weigh form and payment, "We buy at".
        "lib/scrap/rules.ts",
        "lib/catalog/fee.ts",
        "components/booking/scrap-offer-card.tsx",
        "components/booking/scrap-offer-response.tsx",
        "components/partner/scrap-weigh-form.tsx",
        "components/partner/pay-scrap.tsx",
        "components/shared/buy-rates.tsx",
        // Coupons (P9-T01, 06 §17.1): the rules and the form's values, the validation, the staff
        // action and form, the wizard's coupon box.
        "lib/coupons/*.ts",
        "lib/validation/coupons.ts",
        "lib/actions/admin-coupons.ts",
        "components/admin/coupon-form.tsx",
        "components/booking/coupon-field.tsx",
        // P9-T07: AMC plans — rules, form values, validation, the admin action and form.
        "lib/plans/rules.ts",
        "lib/plans/form.ts",
        "lib/plans/purchase.ts",
        // P9-T08: buying plans — display helpers, the customer's actions, Buy, Sell by phone.
        "lib/plans/view.ts",
        // P9-T10: plan reminders — expiry, "ends soon", the due visit.
        "lib/plans/reminders.ts",
        "lib/actions/plans.ts",
        "components/plans/*.tsx",
        "components/admin/sell-plan-form.tsx",
        "lib/validation/plans.ts",
        "lib/actions/admin-plans.ts",
        "components/admin/plan-form.tsx",
        // Referrals (P9-T02, 06 §17.2): the share link, a reward's state, the Copy button.
        "lib/referrals/*.ts",
        // Weekly working slots (P9-T03): the rules, the Working hours form and the staff summary.
        "lib/mechanics/schedule.ts",
        "components/partner/weekly-schedule-form.tsx",
        "components/partner/working-hours-summary.tsx",
        // Slot capacity per city (P9-T04): the counting.
        "lib/bookings/capacity.ts",
        // In-app chat (P9-T11): the window rules, the input and the panel's list; staff reading and
        // hiding (P9-T13): the Chat card and its actions.
        "lib/bookings/chat-rules.ts",
        "lib/validation/chat.ts",
        "lib/chat/*.ts",
        "components/chat/*.tsx",
        "components/admin/booking-chat.tsx",
        "lib/actions/admin-chat.ts",
        "components/referrals/*.tsx",
      ],
      thresholds: { branches: 100, functions: 100, lines: 100, statements: 100 },
    },
  },
});
