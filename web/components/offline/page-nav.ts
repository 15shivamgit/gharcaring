/*
 * Full page loads for the offline page (P6-T08). Kept apart so tests can replace them: jsdom
 * cannot navigate.
 */

/** True on `/{locale}/offline` itself; false when it stands in for a page that couldn't load. */
export function onOfflinePage(): boolean {
  return /\/offline\/?$/.test(window.location.pathname);
}

export function reloadPage() {
  window.location.reload();
}

export function openPage(href: string) {
  window.location.assign(href);
}
