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

export const svgDataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
