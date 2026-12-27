import "server-only";

/**
 * An SVG as an <img> address, for generated icons (ImageResponse). Not in `logo-svg.ts`: the page
 * header imports that one in the browser, and webpack (the Hostinger build) then adds its 8 KB
 * `Buffer` stand-in to every page.
 */
export const svgDataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
