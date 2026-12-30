import "server-only";
import { revalidateTag, updateTag } from "next/cache";
import { after } from "next/server";

/*
 * Clears cached content after a save (02 §8). Use this, not `updateTag` / `revalidateTag`.
 *
 * Next stamps a prerendered page with the time its render ENDED, and an expired tag only drops pages
 * stamped before it. A page that read the old rows just before the save and finished just after it
 * therefore counts as fresh, and visitors get the old content until the page's own time runs out (up
 * to an hour). So the tags are expired twice: at once, and again when such a render has finished.
 */

/** Longer than a page takes to render. */
export const IN_FLIGHT_MS = 5_000;

/** From a Server Action, after the write has committed: the next request reads the new rows. */
export function expireTags(...tags: string[]): void {
  for (const tag of tags) updateTag(tag);
  expireAgain(tags);
}

/** The same from a Route Handler (cron), where `updateTag` isn't allowed. */
export function expireTagsFromRoute(...tags: string[]): void {
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  expireAgain(tags);
}

function expireAgain(tags: string[]): void {
  if (tags.length === 0) return;
  try {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, IN_FLIGHT_MS));
      for (const tag of tags) revalidateTag(tag, { expire: 0 });
    });
  } catch {
    // outside a request scope (unit tests)
  }
}
