/**
 * The address a page asks for a build file by (guides/07 §2). Webpack names a page's file after its
 * route (`app/[locale]/offline/page-….js`) and the browser asks for `%5Blocale%5D`; the service worker
 * finds a precached file by its exact address, so a list with `[locale]` never matches and the offline
 * page opens without its script: no bookings, no start code. Turbopack's names have no brackets.
 */
export const precacheUrl = (url: string): string => url.replaceAll("[", "%5B").replaceAll("]", "%5D");

/**
 * Whether installing the app downloads this file. Not the admin console's own page files (webpack
 * build): 76 files that no customer or technician opens, and the console doesn't work offline. Staff
 * get them when they open a page.
 */
export const inPrecache = (url: string): boolean => !url.includes("/chunks/app/[locale]/admin/");
