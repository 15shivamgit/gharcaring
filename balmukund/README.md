# GharCare PWA — Starter Project

**Tagline:** Your Home, Our Responsibility

This package contains a responsive Progressive Web App prototype for:
- Customer service selection and booking requests
- Local demo booking history
- Demo Admin booking assignment/status management
- Demo Technician availability management
- PWA manifest, icons and offline shell caching

## Run locally
A PWA service worker requires HTTPS or localhost. Do not open `index.html` directly using `file://`.

Using Python:
```bash
python -m http.server 8000
```
Then open `http://localhost:8000`.

Or deploy the folder to a static HTTPS host (for example, your hosting provider's HTTPS web hosting).

## Important: prototype, not production booking infrastructure
The current version stores demo bookings and technician records in the browser's `localStorage`. Data is only on that device/browser. There is no central database, OTP login, real technician notification, live GPS, payment collection, invoice system, or secure role-based access. The Admin/Technician panels are demonstration interfaces and must not be exposed as real admin tools.

## Before public launch
1. Set up a backend database and API (e.g. Supabase/PostgreSQL or Firebase).
2. Add secure customer, technician and admin authentication with role permissions.
3. Store bookings centrally and validate all input server-side.
4. Add technician onboarding, identity/skill verification and service-area coverage.
5. Add SMS/WhatsApp notifications only after consent and provider setup.
6. Integrate a payment gateway only after merchant KYC and server-side payment verification.
7. Publish privacy policy, terms, cancellation/refund rules, inspection-fee disclosure and warranty policy.
8. Test security, backups, accessibility, Android installability and offline behaviour.
9. Configure your real domain, HTTPS, support number and verified business details.

## Pricing note
The inspection fees in the prototype are illustrative values. Confirm local prices, technician payout, taxes, travel fees and warranty conditions before displaying them to customers.

## Brand
- Navy: `#123B69`
- Orange: `#F28C20`
- Green: `#15966A`
- Light background: `#F5F7FA`


## Windows one-click launcher
1. Extract the ZIP completely.
2. Double-click `RUN_GHARCARE.bat`.
3. It opens `http://localhost:8000` in your browser and starts the local server.
4. Keep the black command window open while using the app. Close it to stop the server.
5. If it says Python is missing, install Python and enable **Add Python to PATH**, then try again.
