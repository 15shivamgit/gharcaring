# 03 — UI Design System

**Goal:** an interface that looks trustworthy and clean, is easy for first-time smartphone users, reads well in Hindi, and stays fast. The brand colours come from the prototype (navy · orange · green) and are tuned here so every combination passes **WCAG AA contrast**.

---

## 1. Design principles

1. **One primary action per screen.** It's big, at the bottom, in the thumb zone (sticky CTA).
2. **Icon + label, always.** Never an icon alone (except universally known: back ←, close ✕, call 📞, with an `aria-label`).
3. **Show the price and what happens next.** No surprises.
4. **Calm surfaces, bold actions.** Mostly white and light grey; colour is reserved for actions and status.
5. **Big and readable.** 16 px base, 48 px touch targets, generous spacing, and extra line-height for Devanagari.
6. **Fast feels good.** Skeletons instead of spinners, optimistic updates, no layout shift.

## 2. Colour palette

### Brand & semantic tokens

| Token | Hex | Use | Contrast check |
|---|---|---|---|
| `navy-900` | `#0B2B50` | Hero gradient end, footer | White text 14.3:1 ✅ |
| `navy-700` **primary** | `#123B69` | Header text, primary buttons (secondary style), links, selected states | White on it 11.3:1 ✅ |
| `navy-100` | `#DCE6F2` | Selected chip background | Navy text ✅ |
| `navy-50` | `#EEF3F9` | Tinted sections | — |
| `orange-500` **accent / CTA** | `#F28C20` | **Main CTA buttons** ("Book now", "Confirm", "Accept") | **Dark text `#17283D` on it: 6.1:1 ✅** · White on it: 2.5:1 ❌ never |
| `orange-700` | `#B45309` | Orange *text* on white (prices, highlights) | 5.0:1 ✅ |
| `orange-50` | `#FFF4E6` | Highlight backgrounds, offer cards | — |
| `green-600` | `#15966A` | Icons, check marks, decorative success | White on it 3.7:1 → large text / icons only |
| `green-700` **success** | `#0F7A55` | Success text, "Approve" buttons (white text) | White 5.3:1 ✅ |
| `green-50` | `#EAF7F1` | Success banners, trust strip | — |
| `red-600` **danger** | `#C81E1E` | Errors, destructive buttons | White 5.7:1 ✅; as text ≥ 5.2:1 on bg and red-50 (was `#DC2626`: 4.4:1 on red-50, found by the P8-T11 axe audit) |
| `red-50` | `#FEF2F2` | Error banner background | — |
| `blue-600` **info / active** | `#2563EB` | "In progress" status, info banners | White 5.2:1 ✅ |
| `blue-50` | `#EFF6FF` | Info backgrounds | — |
| `amber-800` / `amber-100` | `#92400E` / `#FEF3C7` | "Pending" chips (text / bg) | ~7:1 ✅ |

### Neutrals

| Token | Hex | Use |
|---|---|---|
| `ink` | `#17283D` | Main text (14.9:1 on white) |
| `ink-muted` | `#475569` | Secondary text. Use it everywhere instead of lighter greys: 7.6:1 on white, 7.1:1 on `bg` |
| `ink-subtle` | `#94A3B8` | Placeholders and disabled only (never body text) |
| `border` | `#E2E8F0` | Card and input borders |
| `bg` | `#F5F7FA` | App background |
| `surface` | `#FFFFFF` | Cards, sheets, inputs |

> ⚠️ The prototype used `#64748B` for muted text on `#F5F7FA`. That is 4.4:1 and **fails AA**. Use `ink-muted #475569`.

### Colour rules
- **Orange = "do this now"** (one per screen). **Navy = brand and secondary actions.** **Green = success and trust.** Never use orange for errors.
- Never use colour as the only signal. Status chips also have an icon and a text label.
- Large colour areas: only the hero (navy gradient) and the active-booking card (navy-50).

### 2.1 Dark mode (P8-T15)

Every surface (website, customer app, partner app, admin console, sign-in) has a light and a dark look.

- **Choice:** a sun / moon switch in each header next to the language toggle (on phones the website shows it in the footer and the admin console in its Menu panel, so the headers fit a phone screen; the admin Sign out shows only its icon there). It is kept on the device (`localStorage` key `gharcare.colorMode`, `light` / `dark`), never on the server, so pages stay cacheable. With no choice the site follows the phone's setting, live.
- **No flash:** a small fixed script in `<head>` (`lib/brand/color-mode.ts`) puts `dark` on `<html>` before the first paint. Tailwind's `dark:` variant follows that class (`@custom-variant dark`).
- **Tokens, not per-component colours:** `:root.dark` in `app/globals.css` gives every token a dark value, so most components need nothing extra:

| Token | Dark value | Role in dark |
|---|---|---|
| `bg` / `surface` / `border` | `#0D1520` / `#151F2D` / `#2A3749` | page, cards, lines |
| `ink` / `ink-muted` / `ink-subtle` | `#E6ECF3` / `#A9B6C6` / `#6F7F94` | text |
| `navy-50` / `navy-100` | `#17263A` / `#1F3350` | tinted sections, selected chips |
| `navy-700` | `#8FB8EB` | links, outline buttons, selected borders, primary fills |
| `navy-900` | `#08111C` | stays the darkest surface: footer, admin sidebar, hero, toasts |
| `orange-500` | unchanged | CTA (text stays dark: `on-accent`) |
| `orange-50` / `orange-700` | `#3A2712` / `#FFB057` | offer tints / orange text |
| `green-*`, `red-*`, `blue-*`, `amber-*` | dark tints (`-50`, `-100`), light text colours | status chips, banners |

- **Two text tokens for solid fills:** `on-strong` (white in light, `#0D1520` in dark) on `bg-navy-700`, `bg-green-700`, `bg-red-600`, `bg-blue-600`; `on-accent` (`#17283D` always) on `bg-orange-500`. Never `text-white` / `text-ink` on those fills.
- White text stays white only on `navy-900` (and the hero gradient, which ends on `navy-100` in dark). Overlays drawn with `bg-ink` add `dark:bg-navy-900`.
- Brand presets and festive accents (AC-T20) have their own dark values (`lib/brand/theme.ts`, written as `html:root.dark`). `lib/brand/theme.test.ts` checks every dark text / background pair for 4.5 : 1 in every preset × accent, and that the default values match `globals.css`.
- The browser toolbar colour follows the phone's setting (`theme-color` with `prefers-color-scheme`). The admin theme preview always shows the light site.

### Status chip mapping (booking_status)

| Status | Chip | Icon (lucide) |
|---|---|---|
| pending | amber | `clock` |
| assigned | blue | `user-check` |
| on_the_way | blue | `bike` |
| arrived | blue | `map-pin` |
| inspecting | blue | `search` |
| estimate_sent | **orange-50 / orange-700** (needs customer action) | `file-text` |
| in_repair | blue | `wrench` |
| completed | green | `check-circle-2` |
| cancelled | grey (`#F1F5F9` / `#475569`) | `x-circle` |

## 3. Tailwind v4 tokens (`web/app/globals.css`)

```css
@import "tailwindcss";

@theme {
  --color-navy-50:  #EEF3F9;  --color-navy-100: #DCE6F2;
  --color-navy-700: #123B69;  --color-navy-900: #0B2B50;
  --color-orange-50: #FFF4E6; --color-orange-500: #F28C20; --color-orange-700: #B45309;
  --color-green-50: #EAF7F1;  --color-green-600: #15966A;  --color-green-700: #0F7A55;
  --color-ink: #17283D; --color-ink-muted: #475569; --color-ink-subtle: #94A3B8;
  --color-border: #E2E8F0; --color-bg: #F5F7FA; --color-surface: #FFFFFF;

  --color-canvas: #F9F3EA;  /* warm website background (marketing pages); dark: #0D1520 */

  --font-sans: "Rupee Local", var(--font-instrument), var(--font-devanagari), ui-sans-serif, system-ui, sans-serif;
  --font-heading: "Rupee Local", var(--font-mulish, var(--font-instrument)), var(--font-devanagari), …; /* @theme inline */

  --radius-sm: 8px; --radius-md: 12px; --radius-lg: 16px; --radius-xl: 24px;
  --shadow-card: 0 1px 2px rgb(16 24 40 / 0.06), 0 1px 3px rgb(16 24 40 / 0.08);
  --shadow-sheet: 0 -8px 24px rgb(16 24 40 / 0.12);
}
```
shadcn/ui CSS variables (`--primary`, `--accent`, `--destructive`…) map to these tokens. Primary maps to navy-700; the CTA button variant uses orange-500 + ink text.

## 4. Typography

- **Fonts:** **Instrument Sans** (body, every page, Latin subset) + **Noto Sans Devanagari** (variable, Devanagari subset), self-hosted via `next/font/google` with `display: 'swap'`. Website (marketing) headings use **Mulish** 700/800 through the `font-heading` utility; Mulish is loaded only in the marketing layout, so the apps and the console never download it. Thanks to `unicode-range`, the Devanagari file downloads only when Hindi text is on the page. The website background is `bg-canvas` (#F9F3EA — the Stitch mock's #F6EDE2 failed 4.5:1 for orange-700 and blue links).
- **Scale** (mobile; desktop +2 px on headings):

  | Token | Size / line-height | Weight | Use |
  |---|---|---|---|
  | `text-display` | 30 / 36 | 700 | Hero headline |
  | `text-h1` | 24 / 32 | 700 | Screen titles |
  | `text-h2` | 20 / 28 | 600 | Section titles |
  | `text-h3` | 18 / 26 | 600 | Card titles |
  | `text-body` | **16 / 26** | 400 | Default |
  | `text-small` | 14 / 22 | 400–500 | Secondary info |
  | `text-caption` | 12 / 18 | 500 | Chips, helper text (never smaller than 12) |

- **Devanagari:** line-height ≥ 1.6 (the body token already gives 1.625). Avoid ALL CAPS and letter-spacing on Hindi text. Avoid weights above 700.
- **Numbers** (OTP, prices, ETA): `font-variant-numeric: tabular-nums`. The OTP displays at 32 px / 700 with wide spacing.

## 5. Layout & spacing

- 4 px grid. Common gaps: 8, 12, 16, 24, 32.
- Mobile page padding 16 px, 24 px from 768 px. **No narrow centred columns** (owner, 2026-12-25: no empty bands left and right): the website, the customer app and the partner app share one content width, `max-w-7xl` (1280 px); admin pages fill the area next to the sidebar. Wide screens get more columns (card grids, a main + side column on detail pages, two-column form fields), not a narrower page; only reading text keeps a line length (`max-w-prose`/`max-w-3xl` on the text itself, left-aligned).
- **No empty blocks** (owner, 2026-12-26): two columns must carry similar height — split the sections between the columns (e.g. profile: header card, Your account, Language left; messages, Help & legal, Sign out right) or don't split; a short side column gets the page's secondary cards (timeline, help, prices) or goes sticky; buttons fill their row or sit in the column of their form (never a lone half-width button with blank beside it); an empty list or state doesn't keep its own full column (shrink it or let the others take the width); short fields pair up (2–3 per row from 640 px; two short selects per row is fine on phones). Every responsive grid has a base `grid-cols-1` (or `grid-cols-2` for paired short fields) so long content can't widen phones, and phones keep DOM order = reading order — move blocks on desktop with lg grid placement, not `order-*`.
- Spacing between blocks 16–24 px (`space-y-4`/`6`), card padding 16–20 px (24 px for hero cards from 768 px); no padded card inside a padded card; page padding top/bottom 24–32 px on the website (`py-6 md:py-8`), 16–24 px in the apps.
- **Customer and partner apps:** sticky top bar (56 px; 64 px from 768 px, where it also holds the tabs as a segmented group — icons only until 1024 px) + bottom nav on phones (64 px, icon + label) + sticky bottom CTA when a screen has a primary action.
- **Admin:** left sidebar (240 px) on ≥ 1024 px; drawer on mobile.
- Safe areas: `env(safe-area-inset-bottom)` padding on the bottom nav and CTA (iOS home indicator).

## 6. Components (shadcn/ui based, in `components/ui` + `components/shared`)

| Component | Notes |
|---|---|
| `Button` | Variants: `cta` (orange-500 bg, ink text), `primary` (navy-700, white), `outline`, `ghost`, `success` (green-700), `danger`. Heights: 48 px (default mobile), 40 px (dense/admin). A loading state keeps the width (no jump) |
| `Card` | White, `radius-lg`, `border` 1 px, `shadow-card` only on interactive cards |
| `ServiceTile` | Square card: SVG icon (48 px), name, "From ₹199". Selected state: 2 px navy border + navy-50 bg |
| `StatusChip` | Icon + label, colours per the mapping table |
| `BookingTimeline` | Vertical steps: done (green check), current (navy pulse dot), upcoming (grey) |
| `OtpInput` | 6 boxes (login) / 4 boxes (start OTP), `inputmode="numeric"`, `autocomplete="one-time-code"`, paste support |
| `OtpDisplay` | Big 4-digit code with a "Share with technician" caption |
| `PriceRow` / `PriceSummary` | Label left, amount right, total bold; `₹` formatting via `formatINR()` |
| `BottomSheet` | Vaul/Radix sheet for pickers (address, slot) on mobile; Dialog on desktop |
| `Toast` | Sonner, top on mobile, 3 s, with an action (Undo/Retry) when useful |
| `EmptyState` | Small illustration + one line + action |
| `Skeleton` | Same size as the real content (prevents CLS) |
| `TopLoader` | (P6-T12) A 3 px orange-500 bar across the top of every screen (root layout) while a page change is on its way: it starts when an internal link is tapped, appears only if the change takes more than 150 ms, creeps towards 90 %, then fills and fades when the new page is shown (or after back/forward). Not for new tabs, downloads, `/api/` links, other sites, `#` jumps or the page you are on; gives up after 10 s. Decorative (`aria-hidden`); with reduced motion it doesn't animate |
| `MapView` / `LocationPicker` / `TrackingMap` | Lazy (`next/dynamic`, `ssr:false`), fixed-height container reserved to avoid CLS |
| `CountdownRing` | Offer timer (SVG) |
| `LanguageToggle` | "हिं / EN" segmented control |

## 7. Iconography & illustrations

- **UI icons:** lucide-react, 20 px (inline) / 24 px (nav), stroke 2, `currentColor`.
- **Service icons:** a custom **duotone SVG set** (navy + orange accents), one per category, stored in `public/icons/services/*.svg`. **Do not use emoji** for services: emoji look different on every Android version and can't be themed (the prototype used emoji).
- **Illustrations:** 3–5 simple flat SVGs (hero, empty bookings, offline, success, partner onboarding). Inline SVG under 8 KB each. No heavy PNG/Lottie on first load.
- **App icon:** the existing house + check mark mark. Produce 192, 512 and **maskable** 512 variants plus an Apple touch icon (180).

## 8. Motion

- 150–200 ms ease-out for presses, sheets and toasts. Marker interpolation ~1 s linear.
- Respect `prefers-reduced-motion` (disable pulses and animated transitions).
- No parallax or decorative motion on load.

## 9. Forms & inputs

- Labels above inputs (never placeholder-only). Helper text below. Errors in red-600 with an icon and a fix suggestion.
- Phone: fixed `+91` prefix, `type="tel"`, `inputmode="numeric"`, `maxLength=10`, validated as `^[6-9]\d{9}$`.
- Use the native date picker only on desktop. On mobile, use **date pills** for the next 7 days, then "More dates".
- Keyboard: the right `inputmode` (`numeric`, `decimal`, `text`) and `enterkeyhint`.
- Disable the submit button while submitting. Show inline success.

## 10. Accessibility checklist (every screen)

- [ ] "Skip to content" link is the first focusable element on every page
- [ ] Contrast meets the table above (text ≥ 4.5:1, large/icons ≥ 3:1) — also for every theme preset (AC-T20 contrast test)
- [ ] Touch targets (NFR-U-02): primary actions and inputs ≥ 48 px tall (`Button` default `h-12`); compact controls ≥ 44 × 44 px (`Button size="sm"` is `h-11`, icon buttons `size-11`, chips and back links `min-h-11`); footer / list text links ≥ 24 px tall (`min-h-6`) or 24 px apart; ≥ 8 px between neighbours
- [ ] Every interactive element is reachable by keyboard with a visible focus ring (`outline: 2px solid navy-700; outline-offset: 2px`)
- [ ] Images have `alt`. Icon-only buttons have `aria-label`
- [ ] Status changes are announced (`role="status"` / `aria-live="polite"`)
- [ ] `lang` attribute matches the locale (`hi` / `en`)
- [ ] Works at 200% text zoom without horizontal scroll
- [ ] Forms have associated labels and error messages linked with `aria-describedby`

**Checked automatically (P8-T11, `web/tests/e2e/a11y.spec.ts`, every CI run):** axe (WCAG 2.0–2.2 A/AA + best practices, no critical/serious issue) on the key screens of all four apps, phone and desktop, Hindi and dark — this covers contrast, names of images, icon buttons and form fields, `lang`, landmarks, and touch targets ≥ 24 px; plus the skip link, a visible focus ring on everything Tab reaches, keyboard-only login and 200 % zoom without sideways scrolling. The theme's contrast pairs (`lib/brand/theme.ts`) include the status colours in both modes. Text inputs show the same focus ring as buttons (don't add `focus:outline-none`). **By hand:** TalkBack (guides/06 §5) and the 44 / 48 px target sizes on new screens (axe checks only the 24 px minimum).

## 11. Screen states (required)

Every data screen implements: **loading** (skeleton) · **empty** (EmptyState with a CTA) · **error** (message + Retry) · **offline** (banner "Aap offline hain", actions disabled) · **success**.
