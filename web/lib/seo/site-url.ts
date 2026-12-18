/** The public site's address without a trailing slash (sitemap, robots, JSON-LD). */
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
