import "server-only";
import { desc } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { redirects, type RedirectSource } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/* Website → Redirects (AC-T21, 09 §7.11): `cms.edit`. Newest first. */

export type RedirectRow = {
  id: string;
  from: string;
  to: string;
  status: number;
  source: RedirectSource;
  hits: number;
  lastHitAt: Date | null;
  createdAt: Date;
};

export async function listRedirects(actor: Actor): Promise<RedirectRow[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({
      id: redirects.id,
      from: redirects.fromPath,
      to: redirects.toPath,
      status: redirects.status,
      source: redirects.source,
      hits: redirects.hits,
      lastHitAt: redirects.lastHitAt,
      createdAt: redirects.createdAt,
    })
    .from(redirects)
    .orderBy(desc(redirects.createdAt), desc(redirects.id));
}
