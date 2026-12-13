import "server-only";
import type { Actor } from "@/lib/auth/actor";
import { listPagesForAdmin, type AdminPageRow } from "@/lib/data/cms";
import { readTokenValues } from "@/lib/data/token-values";
import { loadMessages } from "@/lib/i18n/messages";
import { attentionCount, FIXED_PAGES, pageDefaults } from "./pages";

/*
 * "Needs attention" for content pages (AC-T24, 09 §7.8): placeholders and token errors per page,
 * counted with today's values — in the draft, or else in what is live (a value cleared after
 * publishing). Fixed pages never saved are checked on their default text. Hidden pages are skipped.
 */

export type PagesAttention = { rows: AdminPageRow[]; counts: Record<string, number> };

/** The saved pages (`cms.edit`) and, per slug, how many problems it has (0 = fine). */
export async function pagesAttention(actor: Actor): Promise<PagesAttention> {
  const [rows, values, en, hi] = await Promise.all([listPagesForAdmin(actor), readTokenValues(), loadMessages("en"), loadMessages("hi")]);
  const counts: Record<string, number> = {};
  for (const { slug } of FIXED_PAGES) counts[slug] = attentionCount(pageDefaults(slug, en, hi)!, values);
  for (const row of rows) {
    if (row.status === "archived") {
      delete counts[row.slug];
      continue;
    }
    counts[row.slug] = attentionCount(row.draft, values) || (row.published ? attentionCount(row.published, values) : 0);
  }
  return { rows, counts };
}

/** How many pages need attention (the content editor's dashboard card). */
export function pagesNeedingAttention({ counts }: PagesAttention): number {
  return Object.values(counts).filter((n) => n > 0).length;
}
