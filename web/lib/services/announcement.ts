import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { cmsSettings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { ANNOUNCEMENT_KEY, announcementProblems, announcementSchema } from "@/lib/cms/announcement";
import { sameJson } from "@/lib/cms/json";
import { readTokenValues } from "@/lib/data/token-values";
import { writeAudit } from "./audit";

/*
 * The announcement bar (AC-T22, 09 §7.13). It goes live at once, so saving needs `cms.publish`.
 * The editor sends the `updatedAt` it loaded (null = never saved; CONTENT_CHANGED if it moved). Own
 * lines need both languages and clean tokens (CONTENT_INCOMPLETE, detail = `lines.<n>.<what>`).
 * Audited `cms.announcement` with before/after. The caller expires `cms:announcement` on a change.
 */

export async function saveAnnouncement(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ updatedAt: string; changed: boolean }> {
  if (!hasPermission(actor, "cms.publish")) throw new AppError("FORBIDDEN");
  const { value, loaded } = (input ?? {}) as { value?: unknown; loaded?: unknown };
  if (loaded !== null && (typeof loaded !== "string" || Number.isNaN(Date.parse(loaded)))) throw new AppError("VALIDATION", "loaded");
  const r = announcementSchema.safeParse(value);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const problems = announcementProblems(r.data, await readTokenValues());
  if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));

  try {
    return await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [row] = await tx.select().from(cmsSettings).where(eq(cmsSettings.key, ANNOUNCEMENT_KEY)).for("update");
        if (row ? loaded === null || row.updatedAt.getTime() !== Date.parse(loaded) : loaded !== null) throw new AppError("CONTENT_CHANGED");
        if (row && sameJson(row.value, r.data)) return { updatedAt: row.updatedAt.toISOString(), changed: false };
        if (row) await tx.update(cmsSettings).set({ value: r.data, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsSettings.key, ANNOUNCEMENT_KEY));
        else await tx.insert(cmsSettings).values({ key: ANNOUNCEMENT_KEY, value: r.data, updatedBy: actor.userId, updatedAt: now });
        await writeAudit(tx, actor, { action: "cms.announcement", targetTable: "cms_settings", payload: { before: row?.value ?? null, after: r.data } });
        return { updatedAt: now.toISOString(), changed: true };
      }),
    );
  } catch (error) {
    // Two first saves at once: the second one is "changed meanwhile".
    const e = error as { code?: string; cause?: { code?: string } };
    if (e.code === "ER_DUP_ENTRY" || e.cause?.code === "ER_DUP_ENTRY") throw new AppError("CONTENT_CHANGED");
    throw error;
  }
}
