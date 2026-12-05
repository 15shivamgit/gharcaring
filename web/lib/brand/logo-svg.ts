/** Brand mark as an SVG string, used by generated icons (ImageResponse). */
export const LOGO_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
<rect width="44" height="44" rx="13" fill="#123B69"/>
<path d="M10 23.5 22 13l12 10.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M14 21v11a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 30 32V21" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
<circle cx="38" cy="38" r="9" fill="#15966A" stroke="#fff" stroke-width="2.5"/>
<path d="m34 38.2 2.6 2.6 5-5.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** House + check only (white), for placing on a navy background. */
export const HOUSE_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
<path d="M8 23 24 9l16 14" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M13 20.5V35a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V20.5" fill="none" stroke="#fff" stroke-width="3.6" stroke-linejoin="round"/>
<circle cx="36" cy="36" r="9" fill="#15966A" stroke="#fff" stroke-width="2.6"/>
<path d="m32 36.2 2.6 2.6 5-5.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** Lucide's wrench (24 × 24), for the partner badge. */
export const WRENCH_PATH =
  "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z";

/**
 * "GharCare Partner" mark for icons (ADR-011, P3-T12): the same white house on a navy-900 tile,
 * with an orange badge holding a navy wrench instead of the green check. Navy on orange, not
 * white, for contrast (guides/03).
 */
export const PARTNER_HOUSE_MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
<path d="M8 23 24 9l16 14" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M13 20.5V35a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V20.5" fill="none" stroke="#fff" stroke-width="3.6" stroke-linejoin="round"/>
<circle cx="36" cy="36" r="9.5" fill="#F28C20" stroke="#fff" stroke-width="2.6"/>
<g transform="translate(30 30) scale(0.5)"><path d="${WRENCH_PATH}" fill="none" stroke="#0B2B50" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
</svg>`;

export const svgDataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
