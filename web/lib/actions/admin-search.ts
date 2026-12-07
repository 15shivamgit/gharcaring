"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { adminSearch, type AdminSearchResult } from "@/lib/data/admin-search";

/** The command palette (AC-T02): every staff member; each result group checks its own permission. */
export const adminSearchAction = adminAction("dashboard.view", async (actor, query: unknown): Promise<AdminSearchResult> => {
  return adminSearch(actor, typeof query === "string" ? query : "");
});
